import type { LearningEvent } from "@/modules/workspace-contracts";
import { inclineMisconceptions, normalizeInclineMisconception, type InclineMisconception } from "../domain/incline-guidance";

export const practiceStages = ["concept", "application", "transfer"] as const;
const RECENT_QUESTIONS = 10;
const RECENT_EVIDENCE = 30;

function questionKey(event: LearningEvent) {
  return (event.questionSlotId ?? event.questionId)?.replace(/-r\d+-a\d+$/, "");
}

function isIndependent(event: LearningEvent) {
  return event.outcome === "correct" && event.usedHint === false;
}

function describe(event: LearningEvent) {
  if (event.type === "comparison.observed") return "已完成对照观察";
  if (event.type === "prediction.revealed") return "实验预测有误";
  if (event.outcome !== "correct") return "练习答错";
  return isIndependent(event) ? "独立答对" : "答对 · 未证实独立完成";
}

export function summarizeProfile(events: LearningEvent[], knowledgeId: string) {
  const relevant = events.filter((event) => event.knowledgeId === knowledgeId);
  const answers = relevant.filter((event) => event.type === "answer.submitted" && event.practiceStage && event.outcome !== "unscored");
  const latest = new Map<string, LearningEvent>();
  for (const answer of answers) {
    const key = questionKey(answer);
    if (!key) continue;
    latest.delete(key);
    latest.set(key, answer);
  }
  const learningSamples = [...latest.values()];
  const distinct = learningSamples.slice(-RECENT_QUESTIONS);
  const independent = distinct.filter(isIndependent).length;
  const rate = distinct.length ? Math.round(independent / distinct.length * 100) : null;
  const stages = practiceStages.map((stage) => {
    const items = learningSamples.filter((event) => event.practiceStage === stage);
    const correct = items.filter(isIndependent).length;
    const errors = items.filter((event) => event.outcome !== "correct").length;
    const status = errors >= 2 ? "建议巩固" : items.length < 2 ? "待评估" : correct === items.length ? "掌握较稳" : "练习中";
    return { stage, status, count: items.length, correct };
  });

  const evidence = relevant.slice(-RECENT_EVIDENCE);
  const mistakes = new Map<string, { id: string; label: string; errors: LearningEvent[]; lastIndex: number }>();
  evidence.forEach((event, index) => {
    if (event.outcome !== "incorrect") return;
    const normalized = normalizeInclineMisconception(event.misconceptionId);
    // Older generated IDs encoded an option position rather than a concept.
    const id = normalized ?? (event.misconceptionId?.includes(".ai-") || event.misconceptionId?.includes(".option-")
      ? event.misconceptionLabel : event.misconceptionId ?? event.misconceptionLabel);
    if (!id) return;
    const label = normalized === inclineMisconceptions.threshold ? "静摩擦启动条件"
      : normalized === inclineMisconceptions.force ? "沿面合力与加速度" : event.misconceptionLabel ?? id;
    const previous = mistakes.get(id);
    mistakes.set(id, { id, label, errors: [...(previous?.errors ?? []), event], lastIndex: index });
  });
  const diagnoses = [...mistakes.values()].map(({ id, label, errors, lastIndex }) => {
    const target = normalizeInclineMisconception(id);
    const wrongQuestions = new Set(errors.filter((event) => event.type === "answer.submitted").map(questionKey).filter(Boolean));
    const prediction = errors.some((event) => event.type === "prediction.revealed");
    const repeated = wrongQuestions.size >= 2 || (prediction && wrongQuestions.size >= 1);
    const followUp = target ? evidence.slice(lastIndex + 1).filter((event) => event.practiceTarget === target) : [];
    const verified = followUp.some((event) => event.type === "answer.submitted" && isIndependent(event) && questionKey(event) && !wrongQuestions.has(questionKey(event)));
    const history = [...errors.slice(-2), ...followUp.slice(-4)].map((event) => ({
      id: event.id, label: describe(event), prompt: event.questionSnapshot?.prompt,
    }));
    return { id, label, target, repeated, verified, prediction, wrongCount: wrongQuestions.size, history, lastIndex };
  }).sort((a, b) => Number(a.verified) - Number(b.verified) || Number(b.repeated) - Number(a.repeated) || b.lastIndex - a.lastIndex);
  const needsSupport = diagnoses.some((item) => item.repeated && !item.verified) || stages.some((item) => item.status === "建议巩固");
  const overallIndependent = stages.reduce((sum, stage) => sum + stage.correct, 0);
  const stable = !needsSupport && overallIndependent >= 3 && overallIndependent >= learningSamples.length * 0.75 && stages[0].correct > 0 && stages[1].correct > 0;
  const started = relevant.length > 0;
  const status = needsSupport ? "建议巩固" : !started ? "尚未开始" : learningSamples.length < 3 ? "待评估" : stable ? "掌握较稳" : "练习中";
  const nextStage = stages.find((item) => item.status === "建议巩固")?.stage
    ?? stages.find((item) => item.correct === 0)?.stage ?? "transfer";
  return { answers, distinct, independent, rate, stages, diagnoses, started, stable, status, nextStage };
}

export type ProfileDiagnosis = ReturnType<typeof summarizeProfile>["diagnoses"][number];
export type PracticeTarget = InclineMisconception;
