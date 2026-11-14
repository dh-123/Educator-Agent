import { z } from "zod";
import { knowledgeIds, TEMPLATE_ID } from "./catalog";

export const outcomeSchema = z.enum(["correct", "partial", "incorrect", "unscored"]);
export const attemptSchema = z.object({
  id: z.string().max(80), questionId: z.string().max(80),
  knowledgeId: z.enum(knowledgeIds), outcome: outcomeSchema,
  usedHint: z.boolean(), answer: z.string().max(1200),
  feedback: z.string().max(1200), at: z.string().datetime(),
}).strict();
export type Attempt = z.infer<typeof attemptSchema>;

export const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("plan"), input: z.string().trim().min(2).max(500) }).strict(),
  z.object({ action: z.literal("questions"), templateId: z.literal(TEMPLATE_ID),
    goal: z.string().max(400), history: z.array(attemptSchema).max(80),
    mode: z.enum(["adaptive", "curated"]),
  }).strict(),
  z.object({ action: z.literal("answer"), questionId: z.string().uuid(),
    answer: z.string().trim().min(1).max(1200), usedHint: z.boolean(),
  }).strict(),
]);

export const intentSchema = z.object({
  status: z.enum(["matched", "unsupported", "clarify"]),
  goal: z.string().min(1).max(400), message: z.string().max(400),
}).strict();

export const questionDraftSchema = z.object({
  type: z.enum(["choice", "fill", "explanation"]),
  knowledgeId: z.enum(knowledgeIds),
  basis: z.enum(["knowledge", "materials"]),
  sourceIds: z.array(z.enum(["phenomenon", "sequence", "ions", "evidence", "original", "reference"])).min(1).max(4),
  stem: z.string().min(8).max(400),
  options: z.array(z.string().min(1).max(200)).max(4),
  answer: z.string().min(1).max(600),
  acceptedAnswers: z.array(z.string().min(1).max(120)).max(8),
  explanation: z.string().min(8).max(900), hint: z.string().min(4).max(300),
  checkpoints: z.array(z.string().min(1).max(250)).min(1).max(4),
}).strict();
export type QuestionDraft = z.infer<typeof questionDraftSchema>;
export const questionBatchSchema = z.object({ questions: z.array(questionDraftSchema).length(3) }).strict();
export const gradingSchema = z.object({ outcome: outcomeSchema, feedback: z.string().min(4).max(1200) }).strict();

export type PublicQuestion = Pick<QuestionDraft, "type" | "knowledgeId" | "basis" | "stem" | "options" | "hint"> & {id: string};
export type Grading = z.infer<typeof gradingSchema> & {questionId: string; explanation: string; answer: string};

export function validateQuestion(question: QuestionDraft): QuestionDraft {
  const q = questionDraftSchema.parse(question);
  // Models sometimes repeat A./B. prefixes; labels are rendered by the UI.
  q.options = q.options.map((option) => option.replace(/^\s*[A-D][.．、)）:：]\s*/i, "").trim());
  if (q.type === "choice" && (q.options.length !== 4 || !/^[ABCD]$/.test(q.answer)
    || new Set(q.options.map((x) => x.trim())).size !== 4)) throw new Error("INVALID_QUESTION");
  if (q.type !== "choice" && q.options.length !== 0) throw new Error("INVALID_QUESTION");
  if (q.type === "fill" && !q.acceptedAnswers.length) throw new Error("INVALID_QUESTION");
  if (q.basis === "materials" && !q.sourceIds.some((id) => id === "original" || id === "reference")) throw new Error("MISSING_EVIDENCE");
  if (!q.sourceIds.includes(q.knowledgeId)) throw new Error("MISSING_KNOWLEDGE");
  return q;
}
