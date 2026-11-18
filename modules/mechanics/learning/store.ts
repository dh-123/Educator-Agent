import type { LearningEvent, LearningEventInput } from "@/modules/workspace-contracts";

const STORAGE_KEY = "intelligent-tutor:mechanics-learning-events:v1";
const MAX_EVENTS = 300;
const outcomes = new Set(["correct", "partial", "incorrect", "unscored"]);

function isLearningEvent(value: unknown): value is LearningEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<LearningEvent>;
  return event.module === "mechanics"
    && typeof event.id === "string"
    && typeof event.sessionId === "string"
    && typeof event.knowledgeId === "string"
    && typeof event.type === "string"
    && (event.type === "answer.submitted" || event.type === "prediction.revealed")
    && typeof event.outcome === "string" && outcomes.has(event.outcome)
    && (event.misconceptionId === undefined || (typeof event.misconceptionId === "string" && event.misconceptionId.length <= 120))
    && (event.misconceptionLabel === undefined || (typeof event.misconceptionLabel === "string" && event.misconceptionLabel.length <= 240))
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
  return next;
}
