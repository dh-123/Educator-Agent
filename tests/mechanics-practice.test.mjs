import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loaded = new Map();
function load(filename) {
  if (loaded.has(filename)) return loaded.get(filename).exports;
  const compiled = { exports: {} };
  loaded.set(filename, compiled);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const external = createRequire(filename);
  const require = (name) => name.startsWith(".") ? load(path.resolve(path.dirname(filename), name + ".ts")) : external(name);
  new Function("require", "module", "exports", code)(require, compiled, compiled.exports);
  return compiled.exports;
}

const { getPracticeEventMetadata, getPracticeForKnowledgeStage } = load(path.join(root, "modules/mechanics/learning/practice-bank.ts"));
const knowledgeIds = ["incline.prediction", "pulley.prediction", "collision.prediction", "spring.prediction"];
const stages = ["concept", "application", "transfer"];
const { summarizeProfile } = load(path.join(root, "modules/mechanics/learning/profile.ts"));
const { verifyTargetedQuestion } = load(path.join(root, "modules/mechanics/server/targeted-practice.ts"));
const threshold = "incline.static-friction-threshold";
const answer = (id, overrides = {}) => ({
  id, questionId: id, knowledgeId: "incline.prediction", type: "answer.submitted",
  outcome: "correct", usedHint: false, practiceStage: "concept", ...overrides,
});

test("profile separates coverage, recent independent results, and evidence of mastery", () => {
  assert.equal(summarizeProfile([], "incline.prediction").rate, null);
  const repeated = summarizeProfile([answer("a"), answer("a"), answer("a")], "incline.prediction");
  assert.equal(repeated.rate, 100);
  assert.equal(repeated.distinct.length, 1);
  assert.equal(repeated.status, "待评估");
  const profile = summarizeProfile([answer("a"), answer("b", { usedHint: true }), answer("c", { practiceStage: "application" })], "incline.prediction");
  assert.equal(profile.rate, 67);
  assert.equal(profile.stable, false);
  assert.equal(profile.stages[2].status, "待评估");
  assert.equal(summarizeProfile([answer("a"), answer("b"), answer("c", { practiceStage: "application" })], "incline.prediction").stable, true);
});

test("prediction and exercise evidence merge, and assisted or repeated answers do not verify a misconception", () => {
  const records = [
    answer("prediction", { type: "prediction.revealed", outcome: "incorrect", misconceptionId: threshold }),
    answer("wrong", { outcome: "incorrect", misconceptionId: "incline.static-test" }),
    answer("observation", { type: "comparison.observed", outcome: "unscored", practiceTarget: threshold }),
    answer("wrong", { practiceTarget: threshold }),
    answer("aided", { usedHint: true, practiceTarget: threshold }),
  ];
  const before = summarizeProfile(records, "incline.prediction");
  assert.equal(before.diagnoses[0].repeated, true);
  assert.equal(before.diagnoses[0].verified, false);
  assert.ok(before.diagnoses[0].history.some((entry) => entry.label === "已完成对照观察"));
  const after = summarizeProfile([...records, answer("fresh", { practiceTarget: threshold })], "incline.prediction");
  assert.equal(after.diagnoses[0].verified, true);
});

test("overall stage coverage survives newer questions displacing earlier questions from recent activity", () => {
  const foundation = [answer("a"), answer("b")];
  const transfer = answer("t", { practiceStage: "transfer" });
  const applications = Array.from({ length: 12 }, (_, i) => answer(`app-${i}`, { practiceStage: "application" }));
  const result = summarizeProfile([...foundation, transfer, ...applications], "incline.prediction");
  assert.equal(result.distinct.length, 10);
  assert.ok(result.distinct.every((event) => event.practiceStage === "application"));
  assert.equal(result.stages[0].status, "掌握较稳");
  assert.equal(result.stages[2].count, 1);
  assert.equal(result.status, "掌握较稳");
  assert.equal(summarizeProfile([answer("p", { type: "prediction.revealed" })], "incline.prediction").started, true);
});

test("targeted DeepSeek parameters are bounded and answers are recomputed for both branches", () => {
  assert.equal(verifyTargetedQuestion(threshold, { gravityComponent: 18, maxStaticFriction: 14 }).answerIndex, 0);
  assert.equal(verifyTargetedQuestion(threshold, { gravityComponent: 12, maxStaticFriction: 15 }).answerIndex, 1);
  assert.throws(() => verifyTargetedQuestion(threshold, { gravityComponent: 15, maxStaticFriction: 15 }));
  const force = "incline.force-motion-direction";
  assert.equal(verifyTargetedQuestion(force, { massA: 1, massB: 3, forceA: 2, forceB: 6 }).answerIndex, 1);
  assert.equal(verifyTargetedQuestion(force, { massA: 2, massB: 4, forceA: 6, forceB: 8 }).answerIndex, 0);
  assert.equal(verifyTargetedQuestion(force, { massA: 1, massB: 4, forceA: 2, forceB: 12 }).answerIndex, 2);
});

function answerEvent(question, outcome = "correct") {
  return {
    type: "answer.submitted",
    knowledgeId: question.knowledgeId,
    ...getPracticeEventMetadata(question),
    practiceStage: question.stage,
    practiceRound: question.practiceRound,
    questionSource: "curated",
    outcome,
    usedHint: false,
  };
}

for (const knowledgeId of knowledgeIds) {
  for (const stage of stages) {
    test(`${knowledgeId} ${stage}: submitting a question advances to a different slot in the same stage`, () => {
      const parameters = {};
      const aiEvent = {
        type: "answer.submitted",
        knowledgeId,
        questionId: `ai-${knowledgeId}-${stage}`,
        questionSlotId: `ai-${knowledgeId}-${stage}`,
        practiceStage: stage,
        questionSource: "ai",
        outcome: "correct",
        usedHint: false,
      };
      const first = getPracticeForKnowledgeStage(knowledgeId, stage, [aiEvent], parameters);
      assert.ok(first, "expected a curated question after the cached AI question");
      assert.equal(first.stage, stage);
      assert.ok(first.questionSlotId);
      assert.notEqual(first.id, first.questionSlotId, "attempt id must differ from its stable question slot");

      const brokenEvent = { ...answerEvent(first), questionSlotId: first.id };
      const repeated = getPracticeForKnowledgeStage(knowledgeId, stage, [aiEvent, brokenEvent], parameters);
      assert.equal(repeated?.questionSlotId, first.questionSlotId, "the former attempt id would repeat the same slot");

      const next = getPracticeForKnowledgeStage(knowledgeId, stage, [aiEvent, answerEvent(first)], parameters);
      assert.ok(next, "expected another question after submitting the first one");
      assert.equal(next.stage, stage);
      assert.notEqual(next.questionSlotId, first.questionSlotId);
    });
  }
}
