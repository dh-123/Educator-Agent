import type { Ref } from "react";
export type ModuleId = "mechanics" | "electricity" | "chemistry";
export type ModuleSnapshot = { module: ModuleId; schemaVersion: 1; experimentId: string; state: Record<string, unknown> };
export type LearningOutcome = "correct" | "partial" | "incorrect" | "unscored";
export type LearningPracticeStage = "concept" | "application" | "transfer";
export type LearningQuestionSnapshot = { prompt: string; options: string[]; correctAnswerIndex: number };
export type LearningEventInput = {
  type: "answer.submitted" | "prediction.revealed" | "comparison.observed";
  knowledgeId: string;
  outcome: LearningOutcome;
  misconceptionId?: string;
  misconceptionLabel?: string;
  usedHint?: boolean;
  /** Optional learning-practice metadata; existing module events may omit it. */
  questionId?: string;
  questionSlotId?: string;
  practiceStage?: LearningPracticeStage;
  practiceTarget?: string;
  practiceRound?: number;
  practiceRunId?: string;
  answerIndex?: number;
  questionSnapshot?: LearningQuestionSnapshot;
  questionDifficulty?: LearningPracticeStage;
  questionSource?: "curated" | "ai";
  responseTimeMs?: number;
};
export type LearningEvent = LearningEventInput & {
  id: string;
  module: ModuleId;
  sessionId: string;
  occurredAt: number;
};
export type LearningAssessment = {
  module: ModuleId;
  knowledgeId: string;
  status: "needs_support";
  evidenceCount: number;
  confidence: number;
  summary: string;
  evidence: string;
  intervention: string;
};
export type WorkspaceRecord = { name: string; detail: string; experiment?: ModuleSnapshot };
export type WorkspaceHandle = { pause: () => void };
export type WorkspaceProps = { active?: boolean; initialState?: ModuleSnapshot; onStateChange?: (state: ModuleSnapshot) => void; onRecord?: (record: WorkspaceRecord) => void; onLearningEvent?: (event: LearningEventInput) => void; controlRef?: Ref<WorkspaceHandle> };
