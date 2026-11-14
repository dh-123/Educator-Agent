import { randomUUID } from "node:crypto";
import type { Grading, PublicQuestion, QuestionDraft } from "./contracts";
import { validateQuestion } from "./contracts";

const TTL = 2 * 60 * 60 * 1000;
const LIMIT = 1200;
type StoredQuestion = { question: QuestionDraft; expires: number; owner: string };
// Answers remain on the server. This bounded store is intentionally not a durable classroom database.
const store = new Map<string, StoredQuestion>();

export function issueQuestions(questions: QuestionDraft[], owner: string, now = Date.now()): PublicQuestion[] {
  const validated = questions.map(validateQuestion);
  for (const [id, entry] of store) if (entry.expires <= now) store.delete(id);
  while (store.size + validated.length > LIMIT) store.delete(store.keys().next().value!);
  return validated.map((q) => {
    const id = randomUUID(); store.set(id, { question: q, expires: now + TTL, owner });
    return { id, type: q.type, knowledgeId: q.knowledgeId, basis: q.basis, stem: q.stem, options: q.options, hint: q.hint };
  });
}

export function readQuestion(id: string, owner: string, now = Date.now()): QuestionDraft | undefined {
  const entry = store.get(id);
  if (!entry || entry.expires <= now || entry.owner !== owner) return;
  return entry.question;
}

function normalize(answer: string) { return answer.normalize("NFKC").toLowerCase().replace(/[\s，,。.!！；;、]/g, ""); }

export function exactGrade(q: QuestionDraft, answer: string): Grading["outcome"] | undefined {
  if (q.type === "choice") {
    if (!/^[ABCD]$/.test(answer)) throw new Error("INVALID_ANSWER");
    return answer === q.answer ? "correct" : "incorrect";
  }
  if (q.type === "fill" && [q.answer, ...q.acceptedAnswers].some((item) => normalize(item) === normalize(answer))) return "correct";
  // Free answers are not marked wrong by keyword absence; the model must assess them.
}

export const curatedQuestions: QuestionDraft[] = [
  { type: "choice", knowledgeId: "phenomenon", basis: "knowledge", sourceIds: ["phenomenon"],
    stem: "观察到液体呈蓝色时，哪一种判断有更充分的化学依据？", options: ["蓝色一定说明形成沉淀", "还要寻找新固体的形态证据", "背景颜色决定反应产物", "画面清晰就能证明反应正确"],
    answer: "B", acceptedAnswers: [], explanation: "硫酸铜溶液本身也呈蓝色。需要结合蓝色絮状新固体等现象，判断是否形成氢氧化铜沉淀。", hint: "把颜色和物质的状态分开考虑。", checkpoints: ["区分蓝色溶液与新生成固体"] },
  { type: "fill", knowledgeId: "ions", basis: "knowledge", sourceIds: ["ions"],
    stem: "Cu²⁺ + ___ OH⁻ → Cu(OH)₂↓。空缺处的化学计量数是多少？", options: [], answer: "2", acceptedAnswers: ["二", "２"],
    explanation: "一个 Cu²⁺ 与两个 OH⁻ 结合，形成 Cu(OH)₂，满足原子与电荷守恒。", hint: "留意铜离子的电荷与氢氧根离子的电荷。", checkpoints: ["氢氧根离子的系数为2"] },
  { type: "explanation", knowledgeId: "evidence", basis: "materials", sourceIds: ["evidence", "sequence", "original"],
    stem: "现有图片没有呈现两种试剂首次接触的完整过程。能据此断言视频中的沉淀提前出现吗？请说明需要补充什么证据。", options: [], answer: "不能。需要接触前后连续影像，比较首次接触与沉淀首次出现的时刻。", acceptedAnswers: [],
    explanation: "缺少接触前后的完整影像，无法确定先后关系。保留判断并提出需要补充的证据，比猜测更可靠。", hint: "区分“没有看到”与“证明没有发生”。", checkpoints: ["现有证据不足以断言提前出现", "需要接触前后连续影像定位接触及沉淀出现"] },
];
