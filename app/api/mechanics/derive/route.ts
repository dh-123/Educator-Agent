import { cookies } from "next/headers";
import { APIError } from "openai";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/auth/access";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";
import { derivationRequestSchema } from "@/modules/mechanics/domain/derivation";
import { generateDerivation } from "@/modules/mechanics/server/deepseek-derivation";

export const runtime = "nodejs";
export const maxDuration = 40;
const limit = createRateLimiter({ limit: 6, windowMs: 60_000 });
const headers = { "Cache-Control": "no-store" };
const fail = (message: string, status: number) => Response.json({ error: message }, { status, headers });

export async function POST(request: Request) {
  if (!verifyAccessToken((await cookies()).get(ACCESS_COOKIE)?.value)) return fail("请先验证访问码。", 401);
  const rate = limit(getClientIp(request.headers));
  if (!rate.ok) return Response.json({ error: "请求较频繁，请稍后再试。" }, { status: 429, headers: { ...headers, "Retry-After": String(rate.retryAfterSeconds) } });
  let input;
  try {
    const text = await request.text();
    if (text.length > 4096) return fail("请求内容过长。", 413);
    input = derivationRequestSchema.safeParse(JSON.parse(text));
  } catch { return fail("请求格式不正确。", 400); }
  if (!input.success) return fail("实验参数不合法，请重置参数后再试。", 400);
  try { return Response.json(await generateDerivation(input.data), { headers }); }
  catch (error) {
    if (error instanceof Error && error.message === "NOT_CONFIGURED") return fail("服务端尚未配置 DeepSeek 密钥。", 503);
    if (error instanceof Error && error.message === "BUSY") return fail("解析服务繁忙，请稍后再试。", 429);
    if (error instanceof APIError && error.status === 402) return fail("DeepSeek 额度不足，标准推导仍可查看。", 503);
    if (error instanceof APIError && [401, 403, 404].includes(error.status)) return fail("请检查服务端密钥与模型配置。", 503);
    return fail("本次解析未成功生成或格式不符合要求，请稍后手动重试。标准推导仍可查看。", 502);
  }
}
