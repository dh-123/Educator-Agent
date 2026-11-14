"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { KeyRound, ScanText } from "lucide-react";
import { cn } from "cn";
import { Button, buttonVariants } from "@/components/ui/button";
import ExportBar from "@/components/ExportBar";
import QuestionCard from "@/components/QuestionCard";
import { ACCESS_PATH } from "@/lib/auth/config";
import type { OcrClientErrorCode } from "@/lib/ocr/client/request";
import { TESSERACT_PROVIDER, type TesseractErrorCode, type TesseractProgress } from "@/lib/ocr/client/tesseract";
import type { OcrResult, Question } from "@/lib/ocr/types";

/**
 * 识别引擎：deepseek = 主引擎（在线），tesseract = 备选引擎（在浏览器里运行，准确率较低，不支持公式和图形）
 */
export type OcrEngine = "deepseek" | "tesseract";

/**
 * 识别状态：只在 Workspace 的 done 步骤使用；换图、重新裁剪时回到 idle。
 * - loading：备选引擎会带上进度（下载语言包 / 识别百分比）
 * - success：
 *   - result 是识别返回的原始结果（"恢复识别结果"用它）
 *   - questions 是用户可以编辑的副本，没改过的题目和 result.questions 中是同一个对象
 *   - runId 每次识别加 1，用作卡片的 key，重新识别后卡片的编辑状态全部重置
 * - error：按引擎区分错误码，分别显示对应的提示
 */
export type OcrState =
  | { status: "idle" }
  | { status: "loading"; engine: OcrEngine; progress?: TesseractProgress }
  | { status: "success"; result: OcrResult; questions: Question[]; runId: number }
  | { status: "error"; engine: "deepseek"; code: OcrClientErrorCode }
  | { status: "error"; engine: "tesseract"; code: TesseractErrorCode };

/** 是否有题目被用户改过 */
export function hasEdits(ocr: OcrState): boolean {
  return ocr.status === "success" && ocr.questions.some((q, i) => q !== ocr.result.questions[i]);
}

interface OcrResultViewProps {
  ocr: OcrState;
  onQuestionChange: (index: number, next: Question) => void;
  /** 打开"调整图形"弹窗 */
  onEditFigure: (questionIndex: number, figureId: string) => void;
  /** DeepSeek 识别失败后，改用备选引擎识别 */
  onUseFallback: () => void;
}

/** 识别结果总览：加载骨架屏、错误提示、题数统计、复制与导出、题目卡片 */
export default function OcrResultView({ ocr, onQuestionChange, onEditFigure, onUseFallback }: OcrResultViewProps) {
  const t = useTranslations("Ocr");
  const tResult = useTranslations("Result");
  const tFallback = useTranslations("Fallback");

  // 备选引擎：显示下载 / 识别进度，不显示题目骨架屏（它不会拆分题目）
  if (ocr.status === "loading" && ocr.engine === "tesseract") {
    const progress = ocr.progress ?? { phase: "loading", percent: 0 };
    const text =
      progress.phase === "loading"
        ? tFallback("loadingEngine", { percent: progress.percent })
        : tFallback("recognizing", { percent: progress.percent });
    return (
      <div className="flex flex-col gap-3 rounded-lg border p-4">
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {text}
        </p>
        <progress
          className="h-2 w-full overflow-hidden rounded-full accent-primary"
          max={100}
          value={progress.percent}
          aria-label={tFallback("progressLabel")}
        />
        <p className="text-xs text-muted-foreground">{tFallback("notice")}</p>
      </div>
    );
  }

  if (ocr.status === "loading") {
    return (
      <div role="status" aria-live="polite" className="flex flex-col gap-3 rounded-lg border p-4">
        <p className="text-sm text-muted-foreground">{t("recognizing")}</p>
        {/* 骨架屏：模拟一张题目卡片 */}
        <div className="h-5 w-24 animate-pulse rounded bg-muted" />
        <div className="h-4 w-full animate-pulse rounded bg-muted" />
        <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
        <div className="h-24 w-1/2 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-2 gap-2">
          <div className="h-4 animate-pulse rounded bg-muted" />
          <div className="h-4 animate-pulse rounded bg-muted" />
          <div className="h-4 animate-pulse rounded bg-muted" />
          <div className="h-4 animate-pulse rounded bg-muted" />
        </div>
      </div>
    );
  }

  if (ocr.status === "error" && ocr.engine === "tesseract") {
    return (
      <p role="alert" className="text-sm text-destructive">
        {tFallback(`errors.${ocr.code}` as const)}
      </p>
    );
  }

  if (ocr.status === "error") {
    // DeepSeek 失败时都提议改用备选引擎（用户确认的方案：每种失败下备选引擎都能用）
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-destructive/30 p-4">
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${ocr.code}` as const)}
        </p>
        {/* 访问凭证缺失或过期（30 天）：去 /access 重新输入访问码 */}
        {ocr.code === "UNAUTHORIZED" && (
          <Link
            href={ACCESS_PATH}
            aria-label={t("enterAccessCodeLabel")}
            className={cn(buttonVariants({ size: "lg" }), "h-12 self-start sm:h-10")}
          >
            <KeyRound aria-hidden="true" />
            {t("enterAccessCode")}
          </Link>
        )}
        <p className="text-sm text-muted-foreground">{tFallback("offer")}</p>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-12 self-start sm:h-10"
          aria-label={tFallback("useFallbackLabel")}
          onClick={onUseFallback}
        >
          <ScanText aria-hidden="true" />
          {tFallback("useFallback")}
        </Button>
      </div>
    );
  }

  if (ocr.status !== "success") return null;

  const { result, questions, runId } = ocr;
  const figureCount = result.questions.reduce((sum, q) => sum + q.figures.length, 0);
  const seconds = (result.durationMs / 1000).toFixed(1);

  // 备选引擎的结果：只有原文，只读显示，可以复制（用户确认的方案）
  if (result.provider === TESSERACT_PROVIDER) {
    return (
      <section aria-label={tResult("title")} className="flex flex-col gap-4">
        <p aria-live="polite" className="text-sm font-medium">
          {tFallback("summary", { seconds })}
        </p>
        <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">{tFallback("notice")}</p>
        {result.rawText ? (
          <>
            <ExportBar questions={[]} rawText={result.rawText} />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">{tFallback("textTitle")}</p>
              {/* 识别原文按语言原样显示，不翻译 */}
              <pre className="max-h-[70vh] overflow-auto rounded-md border p-3 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">
                {result.rawText}
              </pre>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{tFallback("empty")}</p>
        )}
      </section>
    );
  }

  return (
    <section aria-label={tResult("title")} className="flex flex-col gap-4">
      <p aria-live="polite" className="text-sm font-medium">
        {t("summary", { count: result.questions.length, figures: figureCount, seconds })}
      </p>

      {/* 导出编辑后的内容；没有题目时导出模型原文 */}
      {(questions.length > 0 || result.rawText) && <ExportBar questions={questions} rawText={result.rawText} />}

      {questions.length === 0 && (
        <>
          <p className="text-sm text-muted-foreground">{t("noQuestions")}</p>
          {result.rawText && (
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">{tResult("rawTextTitle")}</p>
              <pre className="max-h-[60vh] overflow-auto rounded bg-muted p-3 text-xs break-all whitespace-pre-wrap">
                {result.rawText}
              </pre>
            </div>
          )}
        </>
      )}

      {questions.map((q, i) => (
        <QuestionCard
          key={`${runId}-${i}`}
          question={q}
          original={result.questions[i]}
          index={i}
          onChange={(next) => onQuestionChange(i, next)}
          onEditFigure={(figureId) => onEditFigure(i, figureId)}
        />
      ))}

      {/* 方便排查公式转写和图形 bbox：只在 pnpm dev 下显示（用户确认的方案），构建后的正式版本不显示 */}
      {process.env.NODE_ENV === "development" && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2 text-muted-foreground">{t("rawJson")}</summary>
          <pre className="max-h-[60vh] overflow-auto rounded bg-muted p-3 text-xs break-all whitespace-pre-wrap">
            {JSON.stringify(result, null, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
