import { cookies } from "next/headers";
import { z } from "zod";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/auth/access";
import { getOcrProvider } from "@/lib/ocr";
import {
  OCR_ERROR_STATUS,
  OCR_IMAGE_FIELD,
  OCR_IMAGE_TYPES,
  OCR_MAX_IMAGE_BYTES,
  OcrError,
  type OcrErrorBody,
  type OcrErrorCode,
  type OcrProvider,
} from "@/lib/ocr/types";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";

// POST /api/ocr：接收 multipart/form-data 中的一张图片（前端生成的压缩版），返回 OcrResult。
// 图片只在内存中处理，不写入磁盘，也不保存。

// 使用 Node.js runtime（openai 包和 Buffer 需要 Node 环境）
export const runtime = "nodejs";
// Vercel 函数最长运行 60 秒；DeepSeek 调用（含重试）控制在 55 秒内。部署时确认套餐允许的上限
export const maxDuration = 60;

/** 每个 IP 每分钟最多 10 次 */
const checkRateLimit = createRateLimiter({ limit: 10, windowMs: 60_000 });

/** multipart 的分隔符和字段头会让请求体比图片本身大一点，按图片上限 + 64KB 预先拒绝过大的请求 */
const MAX_BODY_BYTES = OCR_MAX_IMAGE_BYTES + 64 * 1024;

// 请求校验：先检查格式，再检查大小；issue 的 message 直接使用错误码
const imageSchema = z
  .instanceof(File, { error: "BAD_REQUEST" })
  .superRefine((file, ctx) => {
    if (!(OCR_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      ctx.addIssue({ code: "custom", message: "UNSUPPORTED_TYPE" });
      return;
    }
    if (file.size === 0) {
      ctx.addIssue({ code: "custom", message: "BAD_REQUEST" });
      return;
    }
    if (file.size > OCR_MAX_IMAGE_BYTES) {
      ctx.addIssue({ code: "custom", message: "FILE_TOO_LARGE" });
    }
  });

function errorResponse(code: OcrErrorCode, message: string, headers?: HeadersInit) {
  const body: OcrErrorBody = { error: { code, message } };
  return Response.json(body, {
    status: OCR_ERROR_STATUS[code],
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export async function POST(request: Request) {
  // 0. 访问码：proxy.ts 已经拦过一次，这里再校验一次，防止 proxy 的匹配规则改动后漏掉，白白消耗 DeepSeek 额度。
  //    没有设置 ACCESS_CODE 时直接通过
  const cookieStore = await cookies();
  if (!verifyAccessToken(cookieStore.get(ACCESS_COOKIE)?.value)) {
    return errorResponse("UNAUTHORIZED", "Missing or invalid access cookie");
  }

  // 1. 限流
  const limit = checkRateLimit(getClientIp(request.headers));
  if (!limit.ok) {
    return errorResponse("RATE_LIMITED", "Too many requests", {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  // 2. 检查配置：缺少环境变量时直接返回 CONFIG_MISSING，不读取请求体
  let provider: OcrProvider;
  try {
    provider = getOcrProvider();
  } catch (err) {
    if (err instanceof OcrError) return errorResponse(err.code, err.message);
    throw err;
  }

  // 3. 请求体大小预检（有 Content-Length 时）
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return errorResponse("FILE_TOO_LARGE", `Request body too large: ${contentLength} bytes`);
  }

  // 4. 解析并校验图片
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse("BAD_REQUEST", "Expected multipart/form-data");
  }
  const parsed = imageSchema.safeParse(form.get(OCR_IMAGE_FIELD));
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message;
    const code: OcrErrorCode =
      issue === "UNSUPPORTED_TYPE" || issue === "FILE_TOO_LARGE" ? issue : "BAD_REQUEST";
    return errorResponse(code, `Invalid "${OCR_IMAGE_FIELD}" field: ${issue ?? "unknown"}`);
  }
  const file = parsed.data;

  // 5. 识别
  try {
    const image = Buffer.from(await file.arrayBuffer());
    const result = await provider.recognize(image, file.type);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof OcrError) return errorResponse(err.code, err.message);
    console.error("[ocr] unexpected error", err);
    return errorResponse("OCR_FAILED", err instanceof Error ? err.message : "Unknown error");
  }
}
