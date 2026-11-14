import { z } from "zod";

// OCR 的统一类型、zod 校验和错误码。
// 服务端（/api/ocr、各 Provider）和浏览器端（Workspace 显示结果）共用本文件，
// 所以这里只能依赖 zod，不能引入任何服务端模块或读取环境变量。

/* ------------------------------------------------------------------ */
/* 请求限制                                                            */
/* ------------------------------------------------------------------ */

/** /api/ocr 接受的图片类型（DeepSeek 支持 JPEG、PNG、GIF、WebP；HEIC 已在前端转成 JPEG） */
export const OCR_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type OcrImageType = (typeof OCR_IMAGE_TYPES)[number];

/**
 * /api/ocr 接受的单张图片上限：4MB。
 * 前端发送的压缩版目标 < 1.5MB；这里留足余量，同时低于 Vercel 4.5MB 的请求体上限
 * （multipart 的分隔符和字段头也占一点体积）。
 */
export const OCR_MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** multipart 表单中图片字段的名称 */
export const OCR_IMAGE_FIELD = "image";

/* ------------------------------------------------------------------ */
/* 错误码                                                              */
/* ------------------------------------------------------------------ */

/**
 * /api/ocr 返回的错误码。前端按错误码和当前界面语言显示提示，message 只用于调试。
 * - RATE_LIMITED：本站限流（每个 IP 每分钟 10 次）
 * - FILE_TOO_LARGE / UNSUPPORTED_TYPE / BAD_REQUEST：请求不合法
 * - OCR_TIMEOUT：识别超时
 * - OCR_FAILED：识别服务出错，或返回内容无法使用
 * - OCR_BUSY：识别服务繁忙或限流（DeepSeek 返回 429 / 503）
 * - OCR_BALANCE：DeepSeek 账户余额不足（402）
 * - CONFIG_MISSING：服务端缺少必要的环境变量
 * - CONFIG_INVALID：API Key 无效，或模型名不对
 * - UNAUTHORIZED：未通过访问码校验（阶段 8）
 */
export const OCR_ERROR_CODES = [
  "RATE_LIMITED",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_TYPE",
  "BAD_REQUEST",
  "OCR_TIMEOUT",
  "OCR_FAILED",
  "OCR_BUSY",
  "OCR_BALANCE",
  "CONFIG_MISSING",
  "CONFIG_INVALID",
  "UNAUTHORIZED",
] as const;
export type OcrErrorCode = (typeof OCR_ERROR_CODES)[number];

/** 各错误码对应的 HTTP 状态码 */
export const OCR_ERROR_STATUS: Record<OcrErrorCode, number> = {
  RATE_LIMITED: 429,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_TYPE: 415,
  BAD_REQUEST: 400,
  OCR_TIMEOUT: 504,
  OCR_FAILED: 502,
  OCR_BUSY: 503,
  OCR_BALANCE: 502,
  CONFIG_MISSING: 500,
  CONFIG_INVALID: 500,
  UNAUTHORIZED: 401,
};

/** 统一的错误响应格式 */
export interface OcrErrorBody {
  error: { code: OcrErrorCode; message: string };
}

export function isOcrErrorCode(value: unknown): value is OcrErrorCode {
  return typeof value === "string" && (OCR_ERROR_CODES as readonly string[]).includes(value);
}

/** 服务端抛出的带错误码的异常，由 /api/ocr 转换成统一的错误响应 */
export class OcrError extends Error {
  readonly code: OcrErrorCode;

  constructor(code: OcrErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OcrError";
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* 数据结构                                                            */
/* ------------------------------------------------------------------ */

export type QuestionType = "choice" | "fill" | "answer" | "unknown";

export interface Figure {
  /** 如 "f1"、"f2"，在整个结果中唯一 */
  id: string;
  /** 图形在整张图片中的位置 [x1, y1, x2, y2]，左上角为原点，0–1000 归一化整数；无法定位时为 null */
  bbox: [number, number, number, number] | null;
  /** 简短说明，如 "三角形ABC，D在BC上"，仅作辅助 */
  description?: string;
  /**
   * 只在前端使用：bbox 是用户手动框选的（调整或新增），裁剪时不加边距、不去白边。
   * 模型输出里没有这个字段（zod 会去掉未知字段），所以模型无法设置它。
   */
  manual?: true;
}

export interface QuestionOption {
  /** A/B/C/D */
  label: string;
  /** 选项文字，可为空字符串 */
  text: string;
  /** 选项本身是图形时，指向 figures 中的 id */
  figureId?: string;
}

export interface Question {
  /** 题号，如 "3" 或 "(2)" */
  number: string | null;
  type: QuestionType;
  /** 题干，Markdown + LaTeX；图形位置用占位符 {{figure:f1}} 标记 */
  stem: string;
  options?: QuestionOption[];
  /** 本题包含的所有图形（含选项中的图形） */
  figures: Figure[];
}

export interface OcrResult {
  questions: Question[];
  /** 完整原始文本。模型返回的内容无法解析时，这里放模型原文，questions 为空数组 */
  rawText: string;
  provider: string;
  durationMs: number;
}

export interface OcrProvider {
  name: string;
  recognize(image: Buffer, mimeType: string): Promise<OcrResult>;
}

/* ------------------------------------------------------------------ */
/* zod 校验：校验并整理模型返回的 json                                  */
/* ------------------------------------------------------------------ */
// 原则：结构性错误（缺少 questions、stem 不是字符串等）让校验失败，触发重试；
// 小问题就地修正，不让整个结果失败：
// - bbox 不合法 → null（保留图形条目，前端提示手动框选）
// - 未知题型 → "unknown"
// - 可选字段为 null → 视为没有

const BBOX_MAX = 1000;

/** 严格的 bbox：4 个 0–1000 的整数，且 x1 < x2、y1 < y2 */
export const bboxSchema = z
  .tuple([
    z.number().int().min(0).max(BBOX_MAX),
    z.number().int().min(0).max(BBOX_MAX),
    z.number().int().min(0).max(BBOX_MAX),
    z.number().int().min(0).max(BBOX_MAX),
  ])
  .refine(([x1, y1, x2, y2]) => x1 < x2 && y1 < y2, { message: "bbox must satisfy x1 < x2 and y1 < y2" });

/**
 * 宽松的 bbox：任何值都能通过，不合法时变成 null。
 * 模型偶尔会给出 123.0 这样的小数，先四舍五入再按严格规则检查。
 */
const lenientBboxSchema = z.unknown().transform((value): Figure["bbox"] => {
  const rounded = Array.isArray(value)
    ? value.map((n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : n))
    : value;
  const parsed = bboxSchema.safeParse(rounded);
  return parsed.success ? parsed.data : null;
});

/** 可选字符串：null、undefined、空字符串都视为没有 */
const optionalStringSchema = z
  .string()
  .nullish()
  .transform((v) => (v ? v : undefined));

const figureSchema = z.object({
  id: z.string().min(1),
  bbox: lenientBboxSchema,
  description: optionalStringSchema,
});

const optionSchema = z.object({
  label: z.string(),
  text: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  figureId: optionalStringSchema,
});

/**
 * 去掉题干开头重复的题号。
 * 模型常把题号同时写进 number 和 stem（如 number "7"、stem "7.如图，…"），
 * 页面和导出都会在题干前显示题号，不去掉就会变成 "7 7.如图"。
 * 只有题干开头正好是这个题号、且后面跟着分隔符（. ． 、 : ：）或空白时才去掉，
 * 避免误删 "7.5 米" "7x + 1" 这类内容。题号本身以符号结尾（如 "(2)" "7."）时不再要求分隔符。
 */
export function stripLeadingNumber(stem: string, number: string | null): string {
  const n = number?.trim();
  if (!n) return stem;
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const separator = /[0-9A-Za-z]$/.test(n) ? String.raw`(?:\s*[.．、:：](?!\d)|\s+)` : "";
  const match = new RegExp(String.raw`^\s*${escaped}${separator}\s*`).exec(stem);
  return match ? stem.slice(match[0].length) : stem;
}

const questionSchema = z
  .object({
    // 模型有时把题号写成数字，统一转成字符串
    number: z
      .union([z.string(), z.number()])
      .nullish()
      .transform((v) => (v === null || v === undefined || v === "" ? null : String(v))),
    type: z.enum(["choice", "fill", "answer", "unknown"]).catch("unknown"),
    stem: z.string(),
    options: z
      .array(optionSchema)
      .nullish()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    figures: z
      .array(figureSchema)
      .nullish()
      .transform((v) => v ?? []),
  })
  .transform((q) => ({ ...q, stem: stripLeadingNumber(q.stem, q.number) }));

/** 模型应返回的 json：只包含 questions */
export const modelOutputSchema = z.object({
  questions: z.array(questionSchema),
});

// 编译期检查：zod 解析结果必须能赋值给上面手写的 Question 类型
type ParsedQuestion = z.output<typeof questionSchema>;
const _questionTypeCheck: (q: ParsedQuestion) => Question = (q) => q;
void _questionTypeCheck;

/**
 * 解析模型返回的文本：先 JSON.parse，再用 zod 校验。
 * 失败时返回 null（由调用方决定是否重试）。
 */
export function parseModelOutput(text: string): Question[] | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = modelOutputSchema.safeParse(json);
  return parsed.success ? parsed.data.questions : null;
}

/**
 * 根据结构化结果生成纯文本（rawText）：题号 + 题干 + 选项，题与题之间空一行。
 * 公式保留 LaTeX 源码，图形占位符原样保留。
 */
export function questionsToPlainText(questions: Question[]): string {
  return questions
    .map((q) => {
      const lines = [q.number ? `${q.number} ${q.stem}` : q.stem];
      for (const opt of q.options ?? []) {
        const figure = opt.figureId ? `{{figure:${opt.figureId}}}` : "";
        lines.push(`${opt.label}. ${[opt.text, figure].filter(Boolean).join(" ")}`);
      }
      return lines.join("\n");
    })
    .join("\n\n");
}
