import {
  OCR_IMAGE_FIELD,
  isOcrErrorCode,
  type OcrErrorCode,
  type OcrResult,
} from "@/lib/ocr/types";

// 浏览器端：把压缩版图片发送到 /api/ocr。

/** 浏览器端可能遇到的错误：服务端错误码 + 网络失败 */
export type OcrClientErrorCode = OcrErrorCode | "NETWORK";

export class OcrRequestError extends Error {
  readonly code: OcrClientErrorCode;

  constructor(code: OcrClientErrorCode, message: string) {
    super(message);
    this.name = "OcrRequestError";
    this.code = code;
  }
}

/**
 * 浏览器端的兜底超时：服务端最多运行 60 秒，再加上传图片的时间。
 * 超过这个时间仍没有响应（例如开发服务器卡住），按超时处理，避免界面一直停在"正在识别"。
 */
const CLIENT_TIMEOUT_MS = 75_000;

/**
 * 发送图片并返回识别结果。
 * - 调用方通过 signal 取消（换图、卸载）时，抛出 AbortError，调用方应忽略
 * - 其他失败抛出 OcrRequestError，code 用于按语言显示提示
 */
export async function requestOcr(image: Blob, signal?: AbortSignal): Promise<OcrResult> {
  const form = new FormData();
  const ext = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
  form.append(OCR_IMAGE_FIELD, image, `question.${ext}`);

  // 合并调用方的取消信号和兜底超时（不用 AbortSignal.any，兼容较旧的 iOS Safari）
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CLIENT_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", onAbort);

  try {
    let response: Response;
    try {
      response = await fetch("/api/ocr", { method: "POST", body: form, signal: controller.signal });
    } catch (err) {
      if (timedOut) throw new OcrRequestError("OCR_TIMEOUT", "Client-side timeout");
      if (signal?.aborted) throw err;
      throw new OcrRequestError("NETWORK", err instanceof Error ? err.message : "Network error");
    }

    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      // 响应不是 json（例如平台网关返回的错误页），下面按状态码处理
    }

    if (!response.ok) {
      const error = (data as { error?: { code?: unknown; message?: unknown } } | null)?.error;
      const rawCode = error?.code;
      const code: OcrErrorCode = isOcrErrorCode(rawCode)
        ? rawCode
        : response.status === 413
          ? "FILE_TOO_LARGE"
          : response.status === 504
            ? "OCR_TIMEOUT"
            : "OCR_FAILED";
      const message = typeof error?.message === "string" ? error.message : `HTTP ${response.status}`;
      throw new OcrRequestError(code, message);
    }

    if (!data || typeof data !== "object" || !Array.isArray((data as OcrResult).questions)) {
      throw new OcrRequestError("OCR_FAILED", "Malformed response from /api/ocr");
    }
    return data as OcrResult;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
