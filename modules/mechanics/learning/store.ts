import type { LearningEvent, LearningEventInput } from "@/modules/workspace-contracts";

const STORAGE_KEY = "intelligent-tutor:mechanics-learning-events:v1";
const MAX_EVENTS = 300;
const outcomes = new Set(["correct", "partial", "incorrect", "unscored"]);
const serverSnapshot: LearningEvent[] = [];
let cachedSnapshot: LearningEvent[] | null = null;
const listeners = new Set<() => void>();
function handleStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  cachedSnapshot = null;
  for (const subscriber of listeners) subscriber();
}

function isLearningEvent(value: unknown): value is LearningEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<LearningEvent>;
  return event.module === "mechanics"
    && typeof event.id === "string"
    && typeof event.sessionId === "string"
    && typeof event.knowledgeId === "string"
    && typeof event.type === "string"
    && (event.type === "answer.submitted" || event.type === "prediction.revealed" || event.type === "comparison.observed")
    && typeof event.outcome === "string" && outcomes.has(event.outcome)
    && (event.misconceptionId === undefined || (typeof event.misconceptionId === "string" && event.misconceptionId.length <= 120))
    && (event.misconceptionLabel === undefined || (typeof event.misconceptionLabel === "string" && event.misconceptionLabel.length <= 240))
    && (event.questionId === undefined || (typeof event.questionId === "string" && event.questionId.length <= 180))
    && (event.questionSlotId === undefined || (typeof event.questionSlotId === "string" && event.questionSlotId.length <= 120))
    && (event.practiceStage === undefined || event.practiceStage === "concept" || event.practiceStage === "application" || event.practiceStage === "transfer")
    && (event.practiceTarget === undefined || (typeof event.practiceTarget === "string" && event.practiceTarget.length <= 120))
    && (event.practiceRound === undefined || (Number.isInteger(event.practiceRound) && event.practiceRound >= 0 && event.practiceRound <= 10000))
    && (event.practiceRunId === undefined || (typeof event.practiceRunId === "string" && event.practiceRunId.length <= 80))
    && (event.answerIndex === undefined || (Number.isInteger(event.answerIndex) && event.answerIndex >= 0 && event.answerIndex < 8))
    && (event.questionSnapshot === undefined || (
      typeof event.questionSnapshot === "object" && event.questionSnapshot !== null
      && typeof event.questionSnapshot.prompt === "string" && event.questionSnapshot.prompt.length <= 600
      && Array.isArray(event.questionSnapshot.options) && event.questionSnapshot.options.length >= 2 && event.questionSnapshot.options.length <= 8
      && event.questionSnapshot.options.every((option) => typeof option === "string" && option.length <= 300)
      && Number.isInteger(event.questionSnapshot.correctAnswerIndex)
      && event.questionSnapshot.correctAnswerIndex >= 0
      && event.questionSnapshot.correctAnswerIndex < event.questionSnapshot.options.length
    ))
    && (event.answerIndex === undefined || event.questionSnapshot === undefined || event.answerIndex < event.questionSnapshot.options.length)
    && (event.usedHint === undefined || typeof event.usedHint === "boolean")
    && (event.questionDifficulty === undefined || event.questionDifficulty === "concept" || event.questionDifficulty === "application" || event.questionDifficulty === "transfer")
    && (event.questionSource === undefined || event.questionSource === "curated" || event.questionSource === "ai")
    && (event.responseTimeMs === undefined || (Number.isFinite(event.responseTimeMs) && event.responseTimeMs >= 0 && event.responseTimeMs <= 3600000))
    && typeof event.occurredAt === "number";
}

export function readMechanicsLearningEvents(): LearningEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isLearningEvent).slice(-MAX_EVENTS) : [];
  } catch {
    return [];
  }
}

export function getMechanicsLearningSnapshot(): LearningEvent[] {
  if (typeof window === "undefined") return serverSnapshot;
  if (cachedSnapshot === null) cachedSnapshot = readMechanicsLearningEvents();
  return cachedSnapshot;
}

export function subscribeMechanicsLearningEvents(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", handleStorage);
  };
}

export function appendMechanicsLearningEvent(input: LearningEventInput, sessionId: string): LearningEvent[] {
  const event: LearningEvent = {
    ...input,
    id: crypto.randomUUID(),
    module: "mechanics",
    sessionId,
    occurredAt: Date.now(),
  };
  const next = [...readMechanicsLearningEvents(), event].slice(-MAX_EVENTS);
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Keep this session usable if storage is unavailable. */ }
  cachedSnapshot = next;
  for (const listener of listeners) listener();
  return next;
}
