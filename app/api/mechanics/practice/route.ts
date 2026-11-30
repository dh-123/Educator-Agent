import { NextResponse } from "next/server";
import { z } from "zod";
import OpenAI from "openai";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { targetedPracticePrompt, targetedPracticeSchema, verifyTargetedQuestion } from "@/modules/mechanics/server/targeted-practice";

const q = z.object({ prompt: z.string().min(20).max(600), hint: z.string().min(5).max(240), options: z.array(z.string().min(1).max(200)).length(4), answerIndex: z.number().int().min(0).max(3), explanation: z.string().min(20).max(800), misconceptionLabels: z.array(z.string().max(120).nullable()).length(4) });
const batch = z.object({ questions: z.array(q).length(3) });
const requestFields = z.object({ knowledgeId: z.string().regex(/^(incline|pulley|collision|spring)\.prediction$/), stage: z.enum(["concept", "application", "transfer"]), avoid: z.array(z.string().max(600)).max(20).default([]), target: targetedPracticeSchema.optional() });
const requestSchema = requestFields.refine((input) => !input.target || (input.knowledgeId === "incline.prediction" && input.stage === "concept"));
const savedQuestion = q.extend({ id: z.string(), knowledgeId: requestFields.shape.knowledgeId, stage: requestFields.shape.stage, target: targetedPracticeSchema.optional(), misconceptionIds: z.array(z.string().nullable()).length(4), source: z.literal("ai"), schemaVersion: z.literal(1), createdAt: z.number() });
const savedBank = z.object({ schemaVersion: z.literal(1), questions: z.array(savedQuestion).max(1000) });
const bankPath = path.join(process.cwd(), "modules", "mechanics", "learning", "generated-questions.json");
let pendingWrite = Promise.resolve();
const promptKey = (prompt: string) => prompt.replace(/\s+/g, "").toLowerCase();

async function readBank() {
  try { return savedBank.parse(JSON.parse(await readFile(bankPath, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { schemaVersion: 1 as const, questions: [] };
    throw error;
  }
}

function addToBank(questions: z.infer<typeof savedQuestion>[]) {
  const operation = pendingWrite.then(async () => {
    const existing = await readBank();
    const prompts = new Set(existing.questions.map((item) => promptKey(item.prompt)));
    const unique = questions.filter((item) => !prompts.has(promptKey(item.prompt)));
    if (unique.length) {
      const next = savedBank.parse({ schemaVersion: 1, questions: [...existing.questions, ...unique].slice(-1000) });
      await mkdir(path.dirname(bankPath), { recursive: true });
      const temporaryPath = `${bankPath}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(next, null, 2), "utf8");
      await rename(temporaryPath, bankPath);
    }
    return { unique, existing: existing.questions };
  });
  pendingWrite = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const knowledgeId = params.get("knowledgeId");
  const stage = params.get("stage");
  const bank = await readBank();
  return NextResponse.json({ questions: bank.questions.filter((item) => !item.target && (!knowledgeId || item.knowledgeId === knowledgeId) && (!stage || item.stage === stage)) });
}

export async function POST(request: Request) {
  try {
    const input = requestSchema.parse(await request.json());
    const avoid = new Set(input.avoid.map(promptKey));
    const target = input.target;
    const cached = target ? (await readBank()).questions.filter((item) => item.target === target) : [];
    const available = cached.find((item) => !avoid.has(promptKey(item.prompt)));
    if (available) return NextResponse.json({ questions: [available], source: "ai", cached: true });
    const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
    if (!apiKey) return NextResponse.json({ error: "AI 出题服务尚未配置；可继续使用精选题库。" }, { status: 503 });
    const client = new OpenAI({ apiKey, baseURL: process.env.MECHANICS_LLM_BASE_URL?.trim() || "https://api.deepseek.com", timeout: 45000, maxRetries: 0 });
    const result = await client.chat.completions.create({ model: process.env.MECHANICS_LLM_MODEL?.trim() || process.env.DEEPSEEK_MODEL?.trim() || "deepseek-flash", messages: [
      { role: "system", content: target ? targetedPracticePrompt(target) : `围绕知识点 ${input.knowledgeId} 按阶段 ${input.stage} 生成3道中文单选题。每题只有一个正确答案。输出 JSON 对象 {"questions":[{"prompt":"题干","hint":"提示","options":["选项1","选项2","选项3","选项4"],"answerIndex":0,"explanation":"解析","misconceptionLabels":[null,"误区","误区","误区"]}]}，answerIndex 从0起算。题干条件和单位须完整，解析须可核验。` },
      { role: "user", content: JSON.stringify({ avoidPrompts: [...input.avoid, ...cached.slice(-6).map((item) => item.prompt)] }) },
    ], response_format: { type: "json_object" }, max_completion_tokens: target ? 1000 : 3000 }, { signal: request.signal });
    const content = result.choices[0]?.message.content;
    if (!content || result.choices[0]?.finish_reason !== "stop") throw new Error("模型未完整返回题目");
    const output: unknown = JSON.parse(content);
    const questions = target ? [q.parse(verifyTargetedQuestion(target, output))] : batch.parse(output).questions;
    if (new Set(questions.map((item) => promptKey(item.prompt))).size !== questions.length || questions.some((item) => new Set(item.options.map(promptKey)).size !== 4)) throw new Error("题目或选项重复，已拒绝本批结果");
    const now = Date.now();
    const generated = questions.filter((item) => !avoid.has(promptKey(item.prompt))).map((item) => ({
      ...item, target, id: `ai-${input.knowledgeId}-${randomUUID()}`, knowledgeId: input.knowledgeId, stage: input.stage,
      misconceptionLabels: item.misconceptionLabels.map((label, i) => i === item.answerIndex ? null : label),
      misconceptionIds: item.misconceptionLabels.map((label, i) => label && i !== item.answerIndex ? target ?? `${input.knowledgeId}.ai-${i}` : null),
      source: "ai" as const, schemaVersion: 1 as const, createdAt: now,
    }));
    const { unique, existing } = await addToBank(generated);
    const reusable = unique.length ? unique : existing.filter((item) => item.target === target && item.knowledgeId === input.knowledgeId && item.stage === input.stage && !avoid.has(promptKey(item.prompt))).slice(-(target ? 1 : 3));
    if (target && !reusable.length) throw new Error("没有可用的新变式题");
    return NextResponse.json({ questions: reusable, source: "ai", schemaVersion: 1 });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "请求或题目结构校验未通过。" }, { status: 400 });
    if (error instanceof OpenAI.APIError) {
      return NextResponse.json({ error: error.status === 429 ? "模型额度不足或服务繁忙，请稍后重试。" : "AI 服务暂时不可用，请稍后重试。" }, { status: error.status === 429 ? 429 : 502 });
    }
    const message = error instanceof Error && ["模型未完整返回题目", "题目或选项重复，已拒绝本批结果"].includes(error.message) ? error.message : "AI 出题失败，请稍后重试。";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
