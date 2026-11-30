// Tests for the feasibility calculator engine in page-7-calculator.html.
// Run: node scripts/test_calculator.js   (no dependencies)
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const html = fs.readFileSync(path.join(__dirname, "..", "page-7-calculator-v2-preview.html"), "utf8");
const m = html.match(/\/\/ LEL-CALC-ENGINE-BEGIN([\s\S]*?)\/\/ LEL-CALC-ENGINE-END/);
if (!m) throw new Error("engine markers not found");
const LELCalc = new Function(m[1] + "; return LELCalc;")();
const near = (a, b, tol = 1e-6, msg) => assert(Math.abs(a - b) <= tol, `${msg || ""} expected ${b}, got ${a}`);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const costs = { seafeed: 0.1665, standard: 0.0819, freight: 0 };

t("extra cost: standard blocks now = difference", () => near(LELCalc.extraCostPerDay(costs, "standard"), 0.0846));
t("extra cost: no blocks now = full SeaFeed cost", () => near(LELCalc.extraCostPerDay(costs, "none"), 0.1665));
t("extra cost: freight added to SeaFeed side", () => near(LELCalc.extraCostPerDay({ ...costs, freight: 0.05 }, "standard"), 0.1346));

const dur = { view: "duration", herd: 100, weight: 380, days: 100, adg: 0.9, carry: 1.5, price: 4.85 };
t("same days: hand calculation", () => {
  const r = LELCalc.scenario(dur, 0.0493, 0.0846);
  near(r.extraKgPerHead, 4.93);
  near(r.valuePerHead, 4.93 * 4.85);
  near(r.costPerHead, 8.46);
  near(r.netPerHead, 4.93 * 4.85 - 8.46);
  near(r.netHerd, (4.93 * 4.85 - 8.46) * 100);
  near(r.breakevenUplift, 0.0846 / 4.85);
});
t("same days: break-even uplift gives zero net", () => {
  const be = LELCalc.scenario(dur, 0, 0.0846).breakevenUplift;
  near(LELCalc.scenario(dur, be, 0.0846).netPerHead, 0, 1e-9);
});
t("same days: result does not depend on growth rate or running cost", () => {
  const a = LELCalc.scenario(dur, 0.05, 0.08).netPerHead;
  const b = LELCalc.scenario({ ...dur, adg: 0.4, carry: 9 }, 0.05, 0.08).netPerHead;
  near(a, b);
});

const wt = { view: "weight", herd: 100, weight: 380, target: 480, adg: 0.9, carry: 1.5, price: 4.85 };
t("same target: hand calculation", () => {
  const r = LELCalc.scenario(wt, 0.0493, 0.0846);
  const dU = 100 / 0.9, dS = 100 / 0.9493;
  near(r.daysUsual, dU); near(r.daysSeafeed, dS); near(r.daysSooner, dU - dS);
  near(r.netPerHead, 1.5 * dU - (1.5 + 0.0846) * dS);
  near(r.savedPerHead - r.costPerHead, r.netPerHead, 1e-9, "saved minus SeaFeed spend = net");
  near(r.breakevenUplift, 0.9 * 0.0846 / 1.5);
});
t("same target: break-even uplift gives zero net", () => {
  const be = LELCalc.scenario(wt, 0, 0.0846).breakevenUplift;
  near(LELCalc.scenario(wt, be, 0.0846).netPerHead, 0, 1e-9);
});
t("same target: sale price does not change the result", () => {
  near(LELCalc.scenario(wt, 0.05, 0.08).netPerHead, LELCalc.scenario({ ...wt, price: 2 }, 0.05, 0.08).netPerHead);
});
t("same target: growth fall below zero never reaches target", () => {
  const r = LELCalc.scenario(wt, -1, 0.08);
  assert(r.netPerHead === -Infinity && r.daysSeafeed === Infinity);
});
t("negative growth response is a loss in both views", () => {
  assert(LELCalc.scenario(dur, -0.0442, 0.0846).netPerHead < 0);
  assert(LELCalc.scenario(wt, -0.0442, 0.0846).netPerHead < 0);
});

const S = (net) => ({ netPerHead: net });
t("verdict: all cases positive", () => assert.equal(LELCalc.verdict(S(1), S(2), S(3)).key, "yes"));
t("verdict: low negative, Project positive", () => assert.equal(LELCalc.verdict(S(-1), S(2), S(3)).key, "maybe"));
t("verdict: only high positive", () => assert.equal(LELCalc.verdict(S(-3), S(-1), S(3)).key, "unlikely"));
t("verdict: none positive", () => assert.equal(LELCalc.verdict(S(-3), S(-2), S(-1)).key, "no"));
t("verdict: no range yet", () => {
  assert.equal(LELCalc.verdict(null, S(2), null).key, "early-yes");
  assert.equal(LELCalc.verdict(null, S(-2), null).key, "early-no");
});

t("methane: matches the Project dose model by hand", () => {
  const r = LELCalc.methane(400, 49, 100);
  const dmi = 10, base = 20.7 * dmi, dose = 0.049 * 700 / dmi, rate = -0.00322 + 0.02351 * dose;
  near(r.baselineG, base); near(r.ratePct, rate * 100); near(r.co2eKgPerHead, base * rate * 100 * 28 / 1000);
});
t("methane: dose capped at 35.7 mg/kg DMI", () => near(LELCalc.methane(100, 5000, 1).ratePct, (-0.00322 + 0.02351 * 35.7) * 100));
t("methane: no figure without intake", () => assert.equal(LELCalc.methane(400, 0, 100), null));

t("input checks", () => {
  assert.equal(LELCalc.checkInputs(dur), null);
  assert.equal(LELCalc.checkInputs(wt), null);
  assert(LELCalc.checkInputs({ ...wt, target: 380 }));
  assert(LELCalc.checkInputs({ ...wt, carry: 0 }));
  assert(LELCalc.checkInputs({ ...dur, adg: 0 }));
  assert(LELCalc.checkInputs({ ...dur, adg: 3 }));
  assert(LELCalc.checkInputs({ ...dur, price: NaN }));
  assert(LELCalc.checkInputs({ ...dur, herd: 0 }));
});
console.log(`\n${n} tests passed`);

// ---- Carbon credits (Sea Forest Verra project), v2.1 ----
t("carbon: 80% share less fees, per head per day", () => {
  near(LELCalc.carbonPerHeadPerDay(450, 15), 0.45 * 0.8 * (15 - 0.4));
  assert.equal(LELCalc.carbonPerHeadPerDay(450, 0.2), 0, "price below fees gives zero");
  assert.equal(LELCalc.carbonPerHeadPerDay(0, 15), 0);
});
t("carbon: same days adds income per day and lowers break-even", () => {
  const c = 0.005;
  const a = LELCalc.scenario(dur, 0.0493, 0.0846), b = LELCalc.scenario(dur, 0.0493, 0.0846, c);
  near(b.netPerHead - a.netPerHead, c * 100);
  near(b.carbonPerHead, c * 100);
  near(b.costPerHead, a.costPerHead, 1e-9, "block cost shown gross");
  near(b.breakevenUplift, (0.0846 - c) / 4.85);
  near(LELCalc.scenario(dur, b.breakevenUplift, 0.0846, c).netPerHead, 0, 1e-9);
});
t("carbon: same target adds income over SeaFeed days and lowers break-even", () => {
  const c = 0.005;
  const a = LELCalc.scenario(wt, 0.0493, 0.0846), b = LELCalc.scenario(wt, 0.0493, 0.0846, c);
  near(b.netPerHead - a.netPerHead, c * b.daysSeafeed);
  near(b.breakevenUplift, 0.9 * (0.0846 - c) / 1.5);
  near(LELCalc.scenario(wt, b.breakevenUplift, 0.0846, c).netPerHead, 0, 1e-9);
});
console.log(`\n${n} tests passed (incl. carbon)`);
