import { createDeepSeekProvider } from "@/lib/ocr/providers/deepseek";
import { OcrError, type OcrProvider } from "@/lib/ocr/types";

// 根据环境变量 OCR_PROVIDER 选择 OCR 实现。只在服务端调用。
// 环境变量在收到请求时才读取：缺少变量不会让 `pnpm build` 失败，而是在请求时返回 CONFIG_MISSING。

const DEFAULT_PROVIDER = "deepseek";
const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";

export function getOcrProvider(): OcrProvider {
  const name = (process.env.OCR_PROVIDER || DEFAULT_PROVIDER).trim().toLowerCase();

  switch (name) {
    case "deepseek": {
      const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
      if (!apiKey) {
        throw new OcrError("CONFIG_MISSING", "DEEPSEEK_API_KEY is not set");
      }
      const model = process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL;
      return createDeepSeekProvider({ apiKey, model });
    }
    default:
      // Tesseract 备选在浏览器端运行（阶段 7），不经过这个接口
      throw new OcrError("CONFIG_MISSING", `Unknown OCR_PROVIDER: ${name}`);
  }
}
