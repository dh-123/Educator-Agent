import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import ts from "typescript";

const loaded = new Map();
function load(filename) {
  if (loaded.has(filename)) return loaded.get(filename).exports;
  const compiled = { exports: {} }; loaded.set(filename, compiled);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const external = createRequire(filename);
  const require = name => name.startsWith(".") ? load(path.resolve(path.dirname(filename), name + ".ts")) : external(name);
  new Function("require", "module", "exports", code)(require, compiled, compiled.exports);
  return compiled.exports;
}
const root = fileURLToPath(new URL("../modules/mechanics/", import.meta.url));
const { createDerivationService } = load(path.join(root, "server/derivation-service.ts"));
const { derivationRequestSchema, solveDerivation } = load(path.join(root, "domain/derivation.ts"));
const { getPrediction } = load(path.join(root, "domain/learning.ts"));
const { createComparison, COMPARISON_DISTANCE } = load(path.join(root, "simulation/comparison.ts"));
const { FIXED_STEP } = load(path.join(root, "simulation/engine.ts"));
const { comparisonSummary } = load(path.join(root, "domain/comparison-summary.ts"));
const { explainObservation } = load(path.join(root, "domain/observation.ts"));
const input = derivationRequestSchema.parse({ model: "incline", parameters: { theta: 30, mass: 2, mu: 0.2, muStatic: 0.25 } });
const explanation = evidence => ({ overview: "先判定运动，再根据合力求加速度。", steps: evidence.causalChain.map(s => ({ step: s.step, explanation: "结合当前受力和模型条件解释此步。" })), pitfall: "注意区分静摩擦与动摩擦。" });

test("observation explanations distinguish observed states from theoretical outcomes", () => {
  function explain(model, parameters, state, time = 0.5) {
    return explainObservation({ evidence: solveDerivation(derivationRequestSchema.parse({ model, parameters })), parameters, state, time });
  }
  const moving = explain("incline", input.parameters, { v: 1.6, done: 0 });
  assert.match(moving.phenomenon, /0.500 s.*1.60 m\/s.*尚未到达/);
  assert.match(moving.conclusion, /3.203 m\/s²/);
  const ended = explain("incline", input.parameters, { v: 6, done: 1 });
  assert.match(ended.conclusion, /不代表.*撞击/);
  const stationary = explain("incline", { ...input.parameters, theta: 5 }, { v: 0 }, 0);
  assert.match(stationary.cause, /不超过最大静摩擦力.*实际静摩擦力/);
  assert.match(stationary.conclusion, /并非动画未启动/);
  assert.match(explain("pulley", { mA: 5, mB: 0.5, mu: 0.3 }, { v: 0 }).conclusion, /加速度为 0/);
  assert.match(explain("pulley", { mA: 2, mB: 1, mu: 0.2 }, { v: 1 }).cause, /张力.*小于其重力/);
  const cars = { m1: 2, m2: 1, v0: 3, e: 0 };
  assert.match(explain("collision", cars, { collided: 0, v1: 3, v2: 0 }).conclusion, /不能把理论碰后速度当作已观察结果/);
  assert.match(explain("collision", cars, { collided: 1, v1: 2, v2: 2 }).phenomenon, /粘连，同速/);
  assert.match(explain("collision", { ...cars, e: 1 }, { collided: 1, v1: 1, v2: 4 }).conclusion, /弹性碰撞，理论总动能守恒/);
  const spring = explain("spring", { mass: 0.5, k: 50, amplitude: 0.1 }, { x: 0, v: 1, Ek: 0.25, Ep: 0, done: 0 });
  assert.match(spring.phenomenon, /0.000 m.*动能 0.250 J/);
  assert.match(spring.conclusion, /机械能恒为 0.250 J/);
});

test("comparison conclusions distinguish arrival, equilibrium, period and collision boundaries", () => {
  function finish(model, parametersA, parametersB) {
    const trials = [parametersA, parametersB].map((parameters, i) => ({ slot: i ? "B" : "A", parameters, evidence: solveDerivation(derivationRequestSchema.parse({ model, parameters })) }));
    const runner = createComparison(trials);
    if (!runner.read().done) assert.equal(comparisonSummary(trials, runner.read()), "");
    for (let i = 0; i < 10000 && !runner.read().done; i++) runner.step();
    assert.ok(runner.read().done);
    const result = comparisonSummary(trials, runner.read()); runner.dispose(); return result;
  }
  const base = input.parameters;
  assert.match(finish("incline", base, { ...base, theta: 45 }), /B 组比另一组早到达.*B 组加速度更大/);
  assert.match(finish("incline", base, { ...base, mass: 5 }), /加速度相同.*同时到达/);
  assert.match(finish("incline", { ...base, theta: 5 }, base), /A 组保持静止.*静止组没有到达时间/);
  assert.match(finish("incline", { ...base, theta: 5 }, { ...base, theta: 5 }), /两组均保持静止/);
  assert.match(finish("spring", { mass: 0.5, k: 50, amplitude: 0.1 }, { mass: 1, k: 50, amplitude: 0.1 }), /周期.*三个周期/);
  assert.match(finish("collision", { m1: 2, m2: 1, v0: 3, e: 1 }, { m1: 2, m2: 1, v0: 3, e: 0 }), /到达画面边界的时间不代表碰撞持续时间/);
});

test("cache and concurrent requests only generate once; expiry and configuration invalidate", async () => {
  let calls = 0, now = 0;
  const derive = createDerivationService(async (_request, evidence) => { calls++; return explanation(evidence); }, () => now);
  const [first, second] = await Promise.all([derive(input, "v1"), derive(input, "v1")]);
  assert.equal(calls, 1); assert.equal(first.cached, false); assert.equal(second.cached, true);
  assert.deepEqual(first.result, second.result);
  assert.equal((await derive(input, "v1")).cached, true);
  await derive(input, "v2"); assert.equal(calls, 2);
  now = 31 * 60_000; await derive(input, "v1"); assert.equal(calls, 3);
});
test("invalid model output is rejected, not cached; formulas are sourced from solver", async () => {
  let calls = 0;
  const derive = createDerivationService(async (_request, evidence) => {
    calls++; const result = explanation(evidence);
    if (calls === 1) result.steps.reverse();
    return result;
  });
  await assert.rejects(derive(input, "v1"), /INVALID_OUTPUT/);
  const valid = await derive(input, "v1"); assert.equal(calls, 2);
  assert.equal(valid.result.steps[0].formula, solveDerivation(input).causalChain[0].formula);
});
test("request bounds reject unknown models, extra fields and inconsistent friction", () => {
  for (const invalid of [{ ...input, model: "sandbox" }, { ...input, answer: "fake" },
    { ...input, parameters: { ...input.parameters, mass: -1 } },
    { ...input, parameters: { ...input.parameters, muStatic: 0.1 } }]) {
    assert.equal(derivationRequestSchema.safeParse(invalid).success, false);
  }
});
test("all four models and static branches produce the expected teaching steps", async () => {
  const derive = createDerivationService(async (_request, evidence) => explanation(evidence));
  for (const request of [input, { model: "incline", parameters: { theta: 5, mass: 2, mu: 0.2, muStatic: 0.25 } },
    { model: "pulley", parameters: { mA: 5, mB: 0.5, mu: 0.6 } },
    { model: "collision", parameters: { m1: 2, m2: 1, v0: 3, e: 0 } },
    { model: "spring", parameters: { mass: 0.5, k: 50, amplitude: 0.1 } }]) {
    const parsed = derivationRequestSchema.parse(request);
    const result = await derive(parsed, "v1");
    assert.equal(result.result.steps.length, solveDerivation(parsed).causalChain.length);
  }
});

test("prediction questions and answers track current physical conditions", () => {
  const cases = [
    [{ model: "incline", parameters: { theta: 30, mass: 2, mu: 0.2, muStatic: 0.25 } }, 2],
    [{ model: "incline", parameters: { theta: 5, mass: 2, mu: 0.2, muStatic: 0.25 } }, 0],
    [{ model: "pulley", parameters: { mA: 2, mB: 1, mu: 0.2 } }, 1],
    [{ model: "pulley", parameters: { mA: 5, mB: 0.5, mu: 0.6 } }, 0],
    [{ model: "collision", parameters: { m1: 2, m2: 1, v0: 3, e: 1 } }, 0],
    [{ model: "collision", parameters: { m1: 2, m2: 1, v0: 3, e: 0 } }, 1],
  ];
  for (const [request, correct] of cases) {
    const prediction = getPrediction(request.model, solveDerivation(request));
    assert.equal(prediction.options.findIndex(option => option.correct), correct);
    assert.equal(prediction.options.filter(option => option.correct).length, 1);
  }
});

test("focused prediction explanation validates index and is cached separately", async () => {
  assert.equal(derivationRequestSchema.safeParse({ ...input, focus: "prediction" }).success, false);
  assert.equal(derivationRequestSchema.safeParse({ ...input, focus: "prediction", prediction: 9 }).success, false);
  let calls = 0;
  const derive = createDerivationService(async (_request, evidence) => { calls++; return explanation(evidence); });
  await derive(input, "v2");
  const focused = derivationRequestSchema.parse({ ...input, focus: "prediction", prediction: 0 });
  await derive(focused, "v2");
  assert.equal(calls, 2);
  assert.equal((await derive(focused, "v2")).cached, true);
});

test("incline force direction metadata matches downward-right plane geometry", () => {
  for (const theta of [5, 30, 60]) {
    const evidence = solveDerivation({ model: "incline", parameters: { theta, mass: 2, mu: 0.2, muStatic: 0.25 } });
    const normal = evidence.forces.find(f => f.name === "N");
    const friction = evidence.forces.find(f => f.name === "f");
    assert.equal(normal.directionDeg, 90-theta);
    assert.equal(friction.directionDeg, 180-theta);
  }
});

function comparisonTrial(slot, model, parameters) {
  return { slot, parameters, evidence: solveDerivation({ model, parameters }) };
}
const incline = (slot, extra = {}) => comparisonTrial(slot, "incline", { theta: 30, mass: 2, mu: 0.2, muStatic: 0.25, ...extra });

test("shared-clock incline comparison produces different arrival times from different accelerations", () => {
  const trials = [incline("A", { mu: 0.05, muStatic: 0.1 }), incline("B", { mu: 0.35, muStatic: 0.4 })];
  const runner = createComparison(trials);
  try {
    let frame;
    for (let i = 0; i < 120; i++) frame = runner.step();
    assert.ok(Math.abs(frame.time - 1) < 1e-10);
    assert.ok(frame.trials[0].state.distance > frame.trials[1].state.distance);
    while (frame.trials[0].arrivedAt === null) frame = runner.step();
    assert.equal(frame.trials[1].arrivedAt, null, "Slower group must continue after faster group finishes");
    const firstFinished = frame.trials[0].state;
    for (let i = 0; i < 10; i++) frame = runner.step();
    assert.deepEqual(frame.trials[0].state, firstFinished, "Arrived group freezes independently");
    for (let i = 0; i < 1000 && !frame.done; i++) frame = runner.step();
    assert.equal(frame.done, true);
    assert.ok(frame.trials[0].arrivedAt < frame.trials[1].arrivedAt);
    trials.forEach((trial, i) => assert.ok(Math.abs(frame.trials[i].arrivedAt - Math.sqrt(2 * COMPARISON_DISTANCE / trial.evidence.answer.a)) < 0.025));
  } finally { runner.dispose(); }
});

test("a stationary comparison group never moves or acquires an arrival time", () => {
  const runner = createComparison([incline("A", { theta: 5 }), incline("B")]);
  try {
    let frame = runner.read();
    for (let i = 0; i < 1000 && !frame.done; i++) frame = runner.step();
    assert.equal(frame.done, true);
    assert.equal(frame.trials[0].stationary, true);
    assert.equal(frame.trials[0].state.along, 80); assert.equal(frame.trials[0].state.v, 0);
    assert.equal(frame.trials[0].arrivedAt, null);
    assert.ok(frame.trials[1].arrivedAt > 0);
    const frozen = runner.read(); runner.step(); assert.deepEqual(runner.read(), frozen);
  } finally { runner.dispose(); }
  const bothStatic = createComparison([incline("A", { theta: 5 }), incline("B", { theta: 5 })]);
  assert.equal(bothStatic.step().time, 0); assert.equal(bothStatic.read().done, true); bothStatic.dispose();
});

test("mass-only force differences do not invent acceleration or arrival-time differences", () => {
  const trials = [incline("A", { mass: 0.5 }), incline("B", { mass: 5 })];
  assert.equal(trials[0].evidence.answer.a, trials[1].evidence.answer.a);
  assert.ok(trials[0].evidence.answer.Gw < trials[1].evidence.answer.Gw);
  const runner = createComparison(trials);
  try {
    let frame = runner.read();
    for (let i = 0; i < 1000 && !frame.done; i++) frame = runner.step();
    assert.equal(frame.done, true);
    assert.ok(Math.abs(frame.trials[0].arrivedAt - frame.trials[1].arrivedAt) <= FIXED_STEP);
  } finally { runner.dispose(); }
});

test("pulley and spring comparisons share time but preserve independent model duration", () => {
  for (const trials of [
    [comparisonTrial("A", "pulley", { mA: 2, mB: 1, mu: 0.2 }), comparisonTrial("B", "pulley", { mA: 2, mB: 2, mu: 0.2 })],
    [comparisonTrial("A", "spring", { mass: 0.5, k: 50, amplitude: 0.1 }), comparisonTrial("B", "spring", { mass: 1, k: 50, amplitude: 0.1 })],
  ]) {
    const runner = createComparison(trials);
    let frame = runner.read();
    for (let i = 0; i < 1000 && !frame.done; i++) frame = runner.step();
    assert.equal(frame.done, true);
    assert.notEqual(frame.trials[0].arrivedAt, frame.trials[1].arrivedAt);
    runner.dispose(); const frozen = runner.read(); runner.step(); assert.deepEqual(runner.read(), frozen);
  }
});
