"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, SquareDashed } from "lucide-react";
import { Button } from "@/components/ui/button";
import BoxOverlay from "@/components/BoxOverlay";
import { FigureCropProvider } from "@/components/FigureCropProvider";
import FigureEditor, { type FigureEditorTarget } from "@/components/FigureEditor";
import ImageCropper from "@/components/ImageCropper";
import ImageUploader from "@/components/ImageUploader";
import OcrResultView, { hasEdits, type OcrEngine, type OcrState } from "@/components/OcrResultView";
import { isHeic } from "@/lib/image/validate";
import { OcrRequestError, requestOcr, type OcrClientErrorCode } from "@/lib/ocr/client/request";
import { recognizeWithTesseract, TesseractError } from "@/lib/ocr/client/tesseract";
import type { Question } from "@/lib/ocr/types";
import {
  FULL_RECT,
  ImageProcessingError,
  loadSourceImage,
  processImage,
  releaseSourceImage,
  type ImageProcessingErrorCode,
  type PercentRect,
  type ProcessedImage,
  type Rotation,
  type SourceImage,
} from "@/lib/image/compress";

/**
 * 流程各步骤：
 * - pick：选择图片（上传 / 拖拽 / 粘贴 / 网页拍照 / 系统相机）
 * - loading：读取图片（HEIC 在这一步转换）
 * - crop：裁剪与旋转（processing 为 true 时正在生成两个版本）
 * - done：两个版本已生成，可以发送压缩版识别（识别状态见 OcrState）
 */
type Step = "pick" | "loading" | "crop" | "done";

/** 处理完成的结果：压缩版的预览地址也放在这里，替换时一起释放 */
interface Result extends ProcessedImage {
  previewUrl: string;
}

function toErrorCode(err: unknown): ImageProcessingErrorCode {
  return err instanceof ImageProcessingError ? err.code : "PROCESS_FAILED";
}

function toMb(bytes: number) {
  return (bytes / 1024 / 1024).toFixed(1);
}

/** 与"添加遗漏的图形"弹窗里的选择框样式一致；手机上字号 16px，避免 iOS 聚焦时放大页面 */
const selectClass =
  "h-12 w-full rounded-md border border-input bg-transparent px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-10 sm:w-auto sm:text-sm";

function isAbortError(err: unknown) {
  return err instanceof DOMException && err.name === "AbortError";
}

/**
 * 主工作区：管理"获取图片 → 裁剪旋转 → 生成高清版与压缩版 → 识别 → 查看与编辑结果"的状态。
 * 状态都保存在这个客户端组件里，切换语言只刷新界面文字，图片、识别结果和编辑内容都不会丢失。
 */
export default function Workspace() {
  const t = useTranslations("Processing");
  const tOcr = useTranslations("Ocr");
  const tResult = useTranslations("Result");
  const tFig = useTranslations("Figures");
  const tEngine = useTranslations("Engine");
  const engineFieldId = useId();

  const [step, setStep] = useState<Step>("pick");
  // 识别引擎：只保存在页面状态里，刷新后恢复成 DeepSeek；切换语言不受影响（用户确认的方案）
  const [engine, setEngine] = useState<OcrEngine>("deepseek");
  const [loadingHeic, setLoadingHeic] = useState(false);
  const [source, setSource] = useState<SourceImage | null>(null);
  // 上一次确认的旋转角度和裁剪框，"重新裁剪"时恢复
  const [rotation, setRotation] = useState<Rotation>(0);
  const [rect, setRect] = useState<PercentRect>(FULL_RECT);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<ImageProcessingErrorCode | null>(null);
  const [ocr, setOcr] = useState<OcrState>({ status: "idle" });
  // 原图上的"显示识别框"开关
  const [showBoxes, setShowBoxes] = useState(false);
  // 调整 / 添加图形的弹窗：target 在关闭动画结束后才清空，避免弹窗内容在淡出时消失
  const [editorTarget, setEditorTarget] = useState<FigureEditorTarget | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  // 每次换图加 1；异步任务完成时如果编号已变，说明用户已经换了图，丢弃过期的结果
  const jobRef = useRef(0);
  // 记录当前占用的资源，卸载时统一释放
  const sourceRef = useRef<SourceImage | null>(null);
  const resultRef = useRef<Result | null>(null);
  // 正在进行的识别请求；换图、重新裁剪、卸载时取消
  const ocrAbortRef = useRef<AbortController | null>(null);
  // 每次识别成功加 1，作为题目卡片的 key 前缀
  const ocrRunRef = useRef(0);

  function replaceSource(next: SourceImage | null) {
    releaseSourceImage(sourceRef.current);
    sourceRef.current = next;
    setSource(next);
  }

  /** 取消正在进行的识别，并清空识别结果 */
  function resetOcr() {
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcr({ status: "idle" });
    setEditorOpen(false);
    setEditorTarget(null);
  }

  /**
   * "重新裁剪""换一张图"会清空识别结果。改过题目或图形时先确认（用户确认的方案），
   * 这两个操作丢掉的比"重新识别"还多。返回 false 表示用户取消。
   */
  function confirmDiscard(): boolean {
    return !hasEdits(ocr) || window.confirm(tResult("confirmDiscard"));
  }

  function openFigureEditor(target: FigureEditorTarget) {
    setEditorTarget(target);
    setEditorOpen(true);
  }

  /** 替换处理结果；识别结果属于旧图片，一并清空 */
  function replaceResult(next: Result | null) {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.previewUrl);
    resultRef.current = next;
    setResult(next);
    resetOcr();
  }

  /**
   * 识别压缩版图片。
   * - deepseek：发送到 /api/ocr
   * - tesseract：在浏览器里识别（图片不离开设备），只得到原文
   * 两种引擎共用同一个取消机制：换图、重新裁剪、卸载时 abort。
   */
  async function runOcr(engineToUse: OcrEngine = engine) {
    if (!result) return;
    // 改过题目时，重新识别前先确认，避免修改被覆盖
    if (hasEdits(ocr) && !window.confirm(tResult("confirmRerun"))) return;
    ocrAbortRef.current?.abort();
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    setOcr({ status: "loading", engine: engineToUse });

    try {
      const data =
        engineToUse === "tesseract"
          ? await recognizeWithTesseract(result.compressed.blob, {
              signal: controller.signal,
              onProgress: (progress) => {
                if (!controller.signal.aborted) setOcr({ status: "loading", engine: "tesseract", progress });
              },
            })
          : await requestOcr(result.compressed.blob, controller.signal);
      if (controller.signal.aborted) return;
      // questions 先直接引用原始结果，用户修改某道题时才替换成新对象
      setOcr({ status: "success", result: data, questions: data.questions, runId: ++ocrRunRef.current });
    } catch (err) {
      // 被取消（换图、重新裁剪、卸载）的请求直接忽略
      if (controller.signal.aborted || isAbortError(err)) return;
      // message 只用于调试，打印在浏览器控制台，不显示给用户
      if (engineToUse === "tesseract") {
        const code = err instanceof TesseractError ? err.code : "FAILED";
        console.warn("[tesseract]", code, err);
        setOcr({ status: "error", engine: "tesseract", code });
      } else {
        const code: OcrClientErrorCode = err instanceof OcrRequestError ? err.code : "OCR_FAILED";
        console.warn("[ocr]", code, err instanceof Error ? err.message : err);
        setOcr({ status: "error", engine: "deepseek", code });
      }
    } finally {
      if (ocrAbortRef.current === controller) ocrAbortRef.current = null;
    }
  }

  /** 编辑某道题：只替换这一题，其他题保持原对象（用于判断是否改过） */
  function updateQuestion(index: number, next: Question) {
    setOcr((prev) =>
      prev.status === "success"
        ? { ...prev, questions: prev.questions.map((q, i) => (i === index ? next : q)) }
        : prev,
    );
  }

  /** 上传组件校验通过的文件：解码（必要时转换 HEIC）后进入裁剪 */
  async function handleFile(file: File) {
    const job = ++jobRef.current;
    replaceResult(null);
    replaceSource(null);
    setRotation(0);
    setRect(FULL_RECT);
    setError(null);
    setLoadingHeic(isHeic(file));
    setStep("loading");

    try {
      const loaded = await loadSourceImage(file);
      if (job !== jobRef.current) {
        releaseSourceImage(loaded);
        return;
      }
      replaceSource(loaded);
      setStep("crop");
    } catch (err) {
      if (job !== jobRef.current) return;
      setError(toErrorCode(err));
      setStep("pick");
    }
  }

  /** 裁剪界面点击"确认"：生成高清版和压缩版 */
  async function handleConfirm(nextRotation: Rotation, nextRect: PercentRect) {
    if (!source) return;
    const job = jobRef.current;
    setRotation(nextRotation);
    setRect(nextRect);
    setError(null);
    setProcessing(true);

    try {
      const processed = await processImage(source, nextRotation, nextRect);
      if (job !== jobRef.current) return;
      replaceResult({ ...processed, previewUrl: URL.createObjectURL(processed.compressed.blob) });
      setStep("done");
    } catch (err) {
      if (job !== jobRef.current) return;
      setError(toErrorCode(err));
    } finally {
      if (job === jobRef.current) setProcessing(false);
    }
  }

  /** 换一张图：释放所有资源，回到选择图片 */
  function reset() {
    jobRef.current++;
    replaceResult(null);
    replaceSource(null);
    setRotation(0);
    setRect(FULL_RECT);
    setProcessing(false);
    setError(null);
    setStep("pick");
  }

  // 卸载时释放原图和预览图的 object URL，并取消正在进行的识别
  useEffect(() => {
    return () => {
      releaseSourceImage(sourceRef.current);
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.previewUrl);
      ocrAbortRef.current?.abort();
    };
  }, []);

  const errorMessage = error ? (
    <p role="alert" className="text-sm text-destructive">
      {t(`errors.${error}` as const)}
    </p>
  ) : null;

  // 页面主体已加宽（结果页需要左右两栏）；选图、读取、裁剪仍保持原来的单栏宽度
  const narrowClass = "mx-auto flex w-full max-w-3xl flex-col gap-3";

  if (step === "loading") {
    return (
      <div className={narrowClass}>
        <p role="status" className="rounded-lg border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
          {loadingHeic ? t("convertingHeic") : t("loading")}
        </p>
      </div>
    );
  }

  if (step === "crop" && source) {
    return (
      <div className={narrowClass}>
        <ImageCropper
          // 换图时重新挂载，清空裁剪组件内部的状态
          key={source.url}
          source={source}
          initialRotation={rotation}
          initialRect={rect}
          busy={processing}
          onConfirm={handleConfirm}
          onReplace={reset}
        />
        {processing && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("processing")}
          </p>
        )}
        {errorMessage}
      </div>
    );
  }

  if (step === "done" && result) {
    // 还没识别时单栏居中；开始识别后：桌面端左边原图、右边识别结果，手机端上下排列
    const twoColumns = ocr.status !== "idle";
    const questions = ocr.status === "success" ? ocr.questions : [];
    const hasBoxes = questions.some((q) => q.figures.some((f) => f.bbox));
    return (
      // 图形裁剪的共享缓存；换图（压缩版地址变化）时重新挂载，释放旧图的所有裁剪结果
      <FigureCropProvider key={result.previewUrl} hd={result.hd}>
      <div
        className={
          twoColumns
            ? "grid w-full gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start"
            : "mx-auto w-full max-w-3xl"
        }
      >
        <section
          className={twoColumns ? "flex min-w-0 flex-col gap-4 lg:sticky lg:top-4" : "flex flex-col gap-4"}
          aria-label={t("resultTitle")}
        >
          <h2 className="text-base font-medium">{t("resultTitle")}</h2>
          <div className="flex justify-center overflow-hidden rounded-lg border bg-muted/30">
            {/* 与图片大小完全相同的容器，识别框按百分比叠加在上面 */}
            <div className="relative max-w-full">
              {/* 预览是浏览器内存中的 blob 地址，next/image 的优化对它不适用，所以使用原生 img */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={result.previewUrl}
                alt={t("previewAlt")}
                className={`block h-auto w-auto max-w-full object-contain ${twoColumns ? "max-h-[60vh]" : "max-h-[70vh]"}`}
              />
              {showBoxes && hasBoxes && <BoxOverlay questions={questions} />}
            </div>
          </div>
          {ocr.status === "success" && questions.length > 0 && (
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              {hasBoxes && (
                <Button
                  type="button"
                  variant={showBoxes ? "secondary" : "outline"}
                  size="lg"
                  className="h-12 sm:h-10"
                  aria-pressed={showBoxes}
                  aria-label={tFig("showBoxesLabel")}
                  onClick={() => setShowBoxes((v) => !v)}
                >
                  <SquareDashed aria-hidden="true" />
                  {tFig("showBoxes")}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-12 sm:h-10"
                aria-label={tFig("addMissingLabel")}
                onClick={() => openFigureEditor({ mode: "add" })}
              >
                <Plus aria-hidden="true" />
                {tFig("addMissing")}
              </Button>
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {t("versionsInfo", {
              hdWidth: result.hd.width,
              hdHeight: result.hd.height,
              hdSize: toMb(result.hd.blob.size),
              width: result.compressed.width,
              height: result.compressed.height,
              size: toMb(result.compressed.blob.size),
            })}
          </p>
          {result.hdDownscaled && <p className="text-xs text-muted-foreground">{t("hdDownscaled")}</p>}
          {ocr.status === "idle" && <p className="text-sm">{t("readyHint")}</p>}
          {/* 识别引擎：默认 DeepSeek；备选引擎在浏览器里运行 */}
          <div className="flex flex-col gap-1">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <label htmlFor={engineFieldId} className="text-sm font-medium">
                {tEngine("label")}
              </label>
              <select
                id={engineFieldId}
                className={selectClass}
                value={engine}
                disabled={ocr.status === "loading"}
                onChange={(e) => setEngine(e.target.value === "tesseract" ? "tesseract" : "deepseek")}
              >
                <option value="deepseek">{tEngine("deepseek")}</option>
                <option value="tesseract">{tEngine("tesseract")}</option>
              </select>
            </div>
            {engine === "tesseract" && <p className="text-xs text-muted-foreground">{tEngine("tesseractHint")}</p>}
          </div>
          {/* 左栏较窄时按钮自动换行 */}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button
              type="button"
              size="lg"
              className="h-12 sm:h-10"
              disabled={ocr.status === "loading"}
              aria-label={ocr.status === "idle" ? tOcr("recognizeLabel") : tOcr("recognizeAgainLabel")}
              onClick={() => void runOcr()}
            >
              {ocr.status === "idle" ? tOcr("recognize") : tOcr("recognizeAgain")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-12 sm:h-10"
              aria-label={t("recropLabel")}
              onClick={() => {
                if (!confirmDiscard()) return;
                resetOcr();
                setStep("crop");
              }}
            >
              {t("recrop")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-12 sm:h-10"
              aria-label={t("replaceLabel")}
              onClick={() => {
                if (confirmDiscard()) reset();
              }}
            >
              {t("replace")}
            </Button>
          </div>
        </section>
        {twoColumns && (
          <div className="min-w-0">
            <OcrResultView
              ocr={ocr}
              onQuestionChange={updateQuestion}
              onEditFigure={(questionIndex, figureId) => openFigureEditor({ mode: "adjust", questionIndex, figureId })}
              // 只用备选引擎识别这一次，不改动"识别引擎"的选择
              onUseFallback={() => void runOcr("tesseract")}
            />
          </div>
        )}
      </div>
      <FigureEditor
        target={editorTarget}
        open={editorOpen}
        questions={questions}
        onOpenChange={setEditorOpen}
        onClosed={() => setEditorTarget(null)}
        onSave={updateQuestion}
      />
      </FigureCropProvider>
    );
  }

  // 选择图片（包括读取失败后回到这里显示错误）
  return (
    <div className={narrowClass}>
      <ImageUploader onFile={handleFile} />
      {errorMessage}
    </div>
  );
}
