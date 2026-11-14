import { z } from "zod";

/** 单张图片最大 10MB */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** 允许的图片 MIME 类型（HEIC 由 lib/image/compress.ts 在前端转换为 JPEG） */
export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

/** 允许的扩展名：部分浏览器读取 HEIC 文件时 MIME 类型为空，需要按扩展名兜底 */
const ACCEPTED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"];

/** 供 <input accept> 使用的字符串 */
export const IMAGE_ACCEPT_ATTR = [...ACCEPTED_IMAGE_TYPES, ".heic", ".heif"].join(",");

export type ImageValidationError = "UNSUPPORTED_TYPE" | "FILE_TOO_LARGE";

function hasAcceptedExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** 判断文件是否为 HEIC/HEIF（Safari 以外的浏览器通常无法直接解码，需要 heic2any 转换） */
export function isHeic(file: { name: string; type: string }): boolean {
  const lower = file.name.toLowerCase();
  return (
    file.type === "image/heic" ||
    file.type === "image/heif" ||
    lower.endsWith(".heic") ||
    lower.endsWith(".heif")
  );
}

// 先检查格式，再检查大小；issue 的 message 直接使用错误码，界面再按当前语言翻译
const imageFileSchema = z
  .object({
    name: z.string(),
    type: z.string(),
    size: z.number(),
  })
  .superRefine((file, ctx) => {
    const typeOk = file.type
      ? (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)
      : hasAcceptedExtension(file.name);
    if (!typeOk) {
      ctx.addIssue({ code: "custom", message: "UNSUPPORTED_TYPE" });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      ctx.addIssue({ code: "custom", message: "FILE_TOO_LARGE" });
    }
  });

/** 校验用户选择的图片，返回错误码；通过时返回 null */
export function validateImageFile(file: File): ImageValidationError | null {
  const result = imageFileSchema.safeParse({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (result.success) return null;
  return result.error.issues[0]?.message === "FILE_TOO_LARGE"
    ? "FILE_TOO_LARGE"
    : "UNSUPPORTED_TYPE";
}
