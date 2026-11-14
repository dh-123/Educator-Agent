import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError } from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { DEEPSEEK_SYSTEM_PROMPT, DEEPSEEK_USER_PROMPT } from "@/lib/ocr/prompt";
import {
  OcrError,
  parseModelOutput,
  questionsToPlainText,
  type OcrErrorCode,
  type OcrProvider,
  type OcrResult,
} from "@/lib/ocr/types";

// DeepSeek OCR 实现（规格 3.3）。只在服务端运行：API Key 由 lib/ocr/index.ts 从环境变量读取后传入。

/** DeepSeek API 地址（规格指定；openai 包会在后面拼接 /chat/completions） */
const DEEPSEEK_BASE_URL = "https://api.deepseek.com";

/** 单次请求超时 */
const REQUEST_TIMEOUT_MS = 25_000;
/** 包括重试在内的总时长上限，给 route 的 maxDuration = 60 留出余量 */
const TOTAL_BUDGET_MS = 55_000;
/** 剩余时间少于这个值就不再重试：一次带图片的识别通常需要 10 秒左右，时间太短重试也来不及 */
const MIN_RETRY_BUDGET_MS = 10_000;
/** 最多请求 2 次（首次 + 重试一次） */
const MAX_ATTEMPTS = 2;
/** 多道题时 json 较长，留足输出长度，防止被截断 */
const MAX_TOKENS = 4096;

/**
 * 关闭思考模式需要的额外请求参数。
 * 规格要求查阅 DeepSeek 官方文档后决定：本次会话无法访问文档，暂不发送任何额外参数，
 * 核实后在这里填写（例如文档给出的思考开关），不需要改动其他代码。
 */
const DISABLE_THINKING_PARAMS: Record<string, unknown> = {};

interface DeepSeekConfig {
  apiKey: string;
  model: string;
}

/** 把 openai 包抛出的异常转换成我们的错误码，并判断是否值得重试 */
function classifyError(err: unknown): { code: OcrErrorCode; retryable: boolean; message: string } {
  // 超时是连接错误的子类，必须先判断
  if (err instanceof APIConnectionTimeoutError) {
    return { code: "OCR_TIMEOUT", retryable: true, message: "DeepSeek request timed out" };
  }
  if (err instanceof APIConnectionError) {
    return { code: "OCR_FAILED", retryable: true, message: `DeepSeek connection error: ${err.message}` };
  }
  if (err instanceof APIError) {
    const status = err.status ?? 0;
    const message = `DeepSeek API error ${status}: ${err.message}`;
    // 401 Key 无效；403 无权限；404 模型名不存在
    if (status === 401 || status === 403 || status === 404) return { code: "CONFIG_INVALID", retryable: false, message };
    // 402 账户余额不足
    if (status === 402) return { code: "OCR_BALANCE", retryable: false, message };
    // 429 被 DeepSeek 限流；503 服务繁忙
    if (status === 429 || status === 503) return { code: "OCR_BUSY", retryable: true, message };
    if (status >= 500) return { code: "OCR_FAILED", retryable: true, message };
    // 400 / 422 等：请求本身有问题（例如模型不支持图片），重试也没用
    return { code: "OCR_FAILED", retryable: false, message };
  }
  return {
    code: "OCR_FAILED",
    retryable: false,
    message: err instanceof Error ? err.message : "Unknown DeepSeek error",
  };
}

/** 模型偶尔会用 ```json 代码块包住输出，去掉后再解析 */
function stripCodeFence(text: string): string {
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text.trim());
  return match ? match[1] : text.trim();
}

export function createDeepSeekProvider({ apiKey, model }: DeepSeekConfig): OcrProvider {
  const client = new OpenAI({
    apiKey,
    baseURL: DEEPSEEK_BASE_URL,
    // 重试和超时由下面的循环统一控制，关掉 openai 包自带的重试，避免总时长失控
    maxRetries: 0,
    timeout: REQUEST_TIMEOUT_MS,
  });

  return {
    name: "deepseek",

    async recognize(image: Buffer, mimeType: string): Promise<OcrResult> {
      const startedAt = Date.now();
      const deadline = startedAt + TOTAL_BUDGET_MS;

      // 图片以 base64 data URL 放在 user 消息里（DeepSeek 的 system 消息只能是纯文字）
      const dataUrl = `data:${mimeType};base64,${image.toString("base64")}`;
      const params: ChatCompletionCreateParamsNonStreaming = {
        model,
        messages: [
          { role: "system", content: DEEPSEEK_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: dataUrl } },
              { type: "text", text: DEEPSEEK_USER_PROMPT },
            ],
          },
        ],
        response_format: { type: "json_object" },
        max_tokens: MAX_TOKENS,
        temperature: 0,
      };
      // DeepSeek 特有的参数不在 openai 包的类型里，合并后再交给 create()
      const body: ChatCompletionCreateParamsNonStreaming = Object.assign({}, params, DISABLE_THINKING_PARAMS);

      // 最近一次拿到的非空原文：两次都解析失败时，把它放进 rawText 返回
      let lastContent = "";
      let lastError: OcrError | null = null;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const remaining = deadline - Date.now();
        if (attempt > 1 && remaining < MIN_RETRY_BUDGET_MS) break;

        let content: string;
        let finishReason: string | null | undefined;
        try {
          const completion = await client.chat.completions.create(body, {
            timeout: Math.min(REQUEST_TIMEOUT_MS, remaining),
            maxRetries: 0,
          });
          const choice = completion.choices[0];
          content = choice?.message?.content?.trim() ?? "";
          finishReason = choice?.finish_reason;
        } catch (err) {
          const { code, retryable, message } = classifyError(err);
          lastError = new OcrError(code, message, { cause: err });
          console.warn(`[ocr:deepseek] attempt ${attempt} failed: ${code} - ${message}`);
          if (!retryable) throw lastError;
          continue;
        }

        // JSON 模式偶尔返回空内容：重试
        if (!content) {
          lastError = new OcrError("OCR_FAILED", `DeepSeek returned empty content (finish_reason: ${finishReason})`);
          console.warn(`[ocr:deepseek] attempt ${attempt}: empty content`);
          continue;
        }

        lastContent = content;
        const questions = parseModelOutput(stripCodeFence(content));
        if (questions) {
          return {
            questions,
            rawText: questionsToPlainText(questions),
            provider: "deepseek",
            durationMs: Date.now() - startedAt,
          };
        }
        // json 不合法或结构不对（finish_reason 为 length 时通常是输出被截断）：重试
        console.warn(`[ocr:deepseek] attempt ${attempt}: invalid json (finish_reason: ${finishReason})`);
      }

      // 拿到过内容但始终无法解析：把模型原文放进 rawText 返回，questions 为空
      if (lastContent) {
        return {
          questions: [],
          rawText: lastContent,
          provider: "deepseek",
          durationMs: Date.now() - startedAt,
        };
      }
      throw lastError ?? new OcrError("OCR_FAILED", "DeepSeek recognition failed");
    },
  };
}
