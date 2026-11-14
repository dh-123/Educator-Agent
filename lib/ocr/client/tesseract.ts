import type { OcrResult } from "@/lib/ocr/types";

// 只取类型，不会把 tesseract.js 打包进首页的代码（运行时用下面的动态 import 加载）。
// tesseract.js 是 CommonJS 包（类型文件是 `export = Tesseract`），类型上模块本身就是整个导出；
// 运行时打包工具一般把它放在 default 上，所以加载时先取 default，没有再用模块本身。
type TesseractLib = typeof import("tesseract.js");
type TesseractWorker = Awaited<ReturnType<TesseractLib["createWorker"]>>;

// 备选 OCR 引擎：Tesseract.js，在浏览器里运行，图片不离开设备（阶段 7）。
// - 只填 rawText，questions 为空数组：不支持公式和图形
// - 程序文件（worker、wasm）和语言包（chi_sim + eng）从 tesseract.js 默认的 CDN 下载（用户确认的方案 A），
//   第一次使用要下载几 MB，之后浏览器会缓存
// - tesseract.js 用动态 import 加载，只有用到备选引擎时才下载；识别完立即关闭 worker，释放手机内存

/** 结果里的 provider 名称，界面用它判断是不是备选引擎的结果 */
export const TESSERACT_PROVIDER = "tesseract";

/** 识别语言：简体中文 + 英文 */
const LANGUAGES = ["chi_sim", "eng"];

/**
 * - LOAD_FAILED：程序文件或语言包下载失败（通常是网络问题）
 * - FAILED：识别过程出错
 */
export type TesseractErrorCode = "LOAD_FAILED" | "FAILED";

export class TesseractError extends Error {
  readonly code: TesseractErrorCode;

  constructor(code: TesseractErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TesseractError";
    this.code = code;
  }
}

/** 进度：loading = 下载并初始化引擎和语言包，recognizing = 识别中；percent 为 0–100 的整数 */
export interface TesseractProgress {
  phase: "loading" | "recognizing";
  percent: number;
}

interface RecognizeOptions {
  /** 换图、重新裁剪、卸载时取消：关闭 worker，抛出 AbortError */
  signal?: AbortSignal;
  onProgress?: (progress: TesseractProgress) => void;
}

function abortError() {
  return new DOMException("Tesseract recognition aborted", "AbortError");
}

/**
 * chi_sim 的识别结果在汉字之间会多出空格（"已 知 函 数"），去掉中文字符和中文标点之间的空格。
 * 英文单词之间、中英文之间的空格保留。
 */
function tidyChineseSpacing(text: string): string {
  const cjk = "\\u3000-\\u303f\\u3400-\\u9fff\\uff00-\\uffef";
  return text.replace(new RegExp(`([${cjk}])[ \\t]+(?=[${cjk}])`, "g"), "$1");
}

/** 用 Tesseract.js 在浏览器里识别图片（传入压缩版即可，长边 ≤ 2000px） */
export async function recognizeWithTesseract(image: Blob, options: RecognizeOptions = {}): Promise<OcrResult> {
  const { signal, onProgress } = options;
  const started = performance.now();
  if (signal?.aborted) throw abortError();

  // 进度只在百分比或阶段变化时上报，避免频繁刷新界面
  let last = "";
  const report = (phase: TesseractProgress["phase"], progress: number) => {
    const percent = Math.max(0, Math.min(100, Math.round(progress * 100)));
    const key = `${phase}:${percent}`;
    if (key === last) return;
    last = key;
    onProgress?.({ phase, percent });
  };
  report("loading", 0);

  let worker: TesseractWorker | null = null;
  const onAbort = () => {
    void worker?.terminate().catch(() => {});
  };
  signal?.addEventListener("abort", onAbort);

  try {
    let created: TesseractWorker;
    try {
      const mod = await import("tesseract.js");
      const Tesseract: TesseractLib = (mod as unknown as { default?: TesseractLib }).default ?? mod;
      if (signal?.aborted) throw abortError();
      // 第二个参数 1 = LSTM 引擎（OEM.LSTM_ONLY），与默认语言包匹配
      created = await Tesseract.createWorker(LANGUAGES, 1, {
        logger: (m) => {
          report(m.status === "recognizing text" ? "recognizing" : "loading", m.progress);
        },
      });
    } catch (err) {
      if (signal?.aborted) throw abortError();
      throw new TesseractError("LOAD_FAILED", err instanceof Error ? err.message : String(err), { cause: err });
    }
    worker = created;
    // 加载期间被取消：worker 刚创建好，立即关闭
    if (signal?.aborted) {
      await created.terminate().catch(() => {});
      throw abortError();
    }

    let text: string;
    try {
      const { data } = await created.recognize(image);
      text = data.text;
    } catch (err) {
      if (signal?.aborted) throw abortError();
      throw new TesseractError("FAILED", err instanceof Error ? err.message : String(err), { cause: err });
    }
    if (signal?.aborted) throw abortError();

    return {
      questions: [],
      rawText: tidyChineseSpacing(text).trim(),
      provider: TESSERACT_PROVIDER,
      durationMs: Math.round(performance.now() - started),
    };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    // 识别完（或出错）立即关闭 worker，释放内存；被取消时 onAbort 已经关闭过，重复调用没有影响
    await worker?.terminate().catch(() => {});
  }
}
