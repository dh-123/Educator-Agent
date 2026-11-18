import { z } from "zod";
import { attemptSchema, questionDraftSchema } from "./domain/contracts";
import { TEMPLATE_ID } from "./domain/catalog";

export class LearningRequestError extends Error {
  constructor(message: string, public code = "REQUEST_FAILED") { super(message); }
}

export async function chemistryRequest<T>(body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/modules/chemistry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) throw new LearningRequestError("访问验证已过期，请重新打开首页并验证访问码。", "UNAUTHORIZED");
    throw new LearningRequestError(data?.error?.message || "请求未完成，请稍后重试。", data?.error?.code);
  }
  return data as T;
}

export const publicQuestionSchema = questionDraftSchema.pick({ type: true, knowledgeId: true, basis: true, stem: true, options: true, hint: true }).extend({ id: z.string().uuid() });
export const practiceBatchSchema = z.object({ questions: z.array(publicQuestionSchema).length(3), source: z.enum(["model", "curated"]), focus: z.array(z.string()) });
export type PracticeBatch = z.infer<typeof practiceBatchSchema>;

export const notebookSchema = z.object({ id: z.string().uuid(), history: z.array(attemptSchema).max(200) });
export type Notebook = z.infer<typeof notebookSchema>;
export const sessionSchema = z.object({ id: z.string().uuid(), templateId: z.literal(TEMPLATE_ID), request: z.string().max(500), goal: z.string().max(400), source: z.enum(["model", "catalog"]) });
export type LearningSession = z.infer<typeof sessionSchema>;

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
