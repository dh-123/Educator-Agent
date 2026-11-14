import { cookies } from "next/headers";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/auth/access";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";


import { answerQuestion, createPractice, planLearning, ChemistryError, isModelConfigured, requestSchema, isSameOriginRequest } from "@/modules/chemistry/server";
import { randomUUID } from "node:crypto";


export const runtime = "nodejs";
export const maxDuration = 60;
const checkLimit = createRateLimiter({ limit: 12, windowMs: 60_000 });
const OWNER_COOKIE = "chemistry_session";
const headers = { "Cache-Control": "no-store" };
function failure(code: string, message: string, status: number) { return Response.json({ error: { code, message } }, { status, headers }); }

export async function GET() {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE)?.value)) return failure("UNAUTHORIZED", "请先验证访问码。", 401);
  return Response.json({ modelConfigured: isModelConfigured(), videoReady: false, imageGenerationReady: false }, { headers });
}

export async function POST(request: Request) {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE)?.value)) return failure("UNAUTHORIZED", "请先验证访问码。", 401);
  // Next can normalize request.url to localhost behind its request adapter.
  // The browser Origin must match the incoming Host, not that internal URL.
  if (!isSameOriginRequest(request.headers)) return failure("FORBIDDEN", "请在学习页面内发起请求。", 403);
  const limit = checkLimit(getClientIp(request.headers));
  if (!limit.ok) return Response.json({ error: { code: "RATE_LIMITED", message: "操作有些频繁，请稍后再试。" } }, { status: 429, headers: { ...headers, "Retry-After": String(limit.retryAfterSeconds) } });
  try {
    // Enforce actual streamed bytes; Content-Length alone is not a request-size boundary.
    const reader = request.body?.getReader();
    if (!reader) return failure("BAD_REQUEST", "请求内容为空。", 400);
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 96_000) { await reader.cancel(); return failure("BODY_TOO_LARGE", "学习记录过长，请减少本次提交内容。", 413); }
      chunks.push(value);
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return failure("BAD_REQUEST", "请求格式不正确。", 400); }
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return failure("BAD_REQUEST", "学习请求内容不完整，请检查后重试。", 400);
    let owner = jar.get(OWNER_COOKIE)?.value;
    if (!owner || !/^[a-f0-9-]{36}$/.test(owner)) {
      owner = randomUUID();
      jar.set(OWNER_COOKIE, owner, { httpOnly: true, sameSite: "lax", secure: new URL(request.url).protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 30 });
    }
    const data = parsed.data;
    const result = data.action === "plan" ? await planLearning(data.input)
      : data.action === "questions" ? await createPractice(data.goal, data.history, data.mode, owner)
        : await answerQuestion(data.questionId, data.answer, owner);
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof ChemistryError) return failure(error.code, error.message, error.status);
    return failure("REQUEST_FAILED", "本次请求未完成，你的学习内容仍会保留。", 500);
  }
}
