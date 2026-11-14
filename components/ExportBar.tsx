"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ClipboardCopy, FileArchive, FileCode, LoaderCircle, Type, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFigureLoader, type FigureCropState } from "@/components/FigureCropProvider";
import { canCopyRich, copyRich, copyText } from "@/lib/export/clipboard";
import { questionsToHtml, type HtmlFigure } from "@/lib/export/html";
import { questionsToMarkdown, questionsToPlainText } from "@/lib/export/text";
import { blobToDataUrl, buildZip, downloadBlob, type ZipEntry } from "@/lib/export/zip";
import { figureFileNameParams } from "@/lib/ocr/figures";
import type { Figure, Question } from "@/lib/ocr/types";

type Action = "text" | "markdown" | "rich" | "zip";
type ExportErrorCode = "COPY_FAILED" | "RICH_UNSUPPORTED" | "RICH_FAILED" | "ZIP_FAILED" | "NO_FIGURES";
type Feedback = { tone: "ok"; key: "copied" | "downloadStarted" } | { tone: "error"; code: ExportErrorCode };

type ReadyFigure = Extract<FigureCropState, { status: "ready" }>;

/** 提示显示多久后自动消失 */
const FEEDBACK_MS = 4000;

interface ExportBarProps {
  /** 编辑后的题目（导出的就是页面上看到的内容） */
  questions: Question[];
  /** 没有题目时（解析失败、备选引擎）导出这段原文 */
  rawText: string;
}

/**
 * 复制与导出：复制纯文本、复制 Markdown、复制为富文本（含图片）、下载全部图片。
 * 图形用页面显示时已经裁剪好的缓存（FigureCropProvider），还没裁剪的会先裁剪。
 */
export default function ExportBar({ questions, rawText }: ExportBarProps) {
  const t = useTranslations("Export");
  const tResult = useTranslations("Result");
  const tFig = useTranslations("Figures");
  const loadFigure = useFigureLoader();
  const [busy, setBusy] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // 卸载后（例如换图）不再更新状态
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 提示几秒后自动消失
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [feedback]);

  const figureMark = t("figureMark");
  const hasFigures = questions.some((q) => q.figures.some((f) => f.bbox));

  /** 依次取出所有有位置的图形的裁剪结果（逐个裁剪，避免手机内存不够） */
  async function collectFigures(
    visit: (questionIndex: number, question: Question, figure: Figure, crop: ReadyFigure) => Promise<void> | void,
  ) {
    if (!loadFigure) return;
    for (const [qi, q] of questions.entries()) {
      for (const f of q.figures) {
        if (!f.bbox) continue;
        // 裁剪失败的图形跳过（富文本里写成文字标记，zip 里不包含）
        const crop = await loadFigure(f.bbox, f.manual === true);
        if (crop.status === "ready") await visit(qi, q, f, crop);
      }
    }
  }

  /** 生成富文本 HTML：图片转成 base64 内嵌 */
  async function buildHtml(): Promise<string> {
    const figures = new Map<string, HtmlFigure>();
    await collectFigures(async (qi, _question, f, crop) => {
      figures.set(`${qi}:${f.id}`, {
        src: await blobToDataUrl(crop.blob),
        width: crop.width,
        height: crop.height,
        pageWidthRatio: crop.pageWidthRatio,
        // 说明来自模型，保持题目原文语言
        alt: f.description
          ? tResult("figureWithDescription", { id: f.id, description: f.description })
          : tResult("figureLabel", { id: f.id }),
      });
    });
    return questionsToHtml(questions, rawText, {
      figureMark,
      getFigure: (qi, id) => figures.get(`${qi}:${id}`) ?? null,
    });
  }

  async function run(action: Action, task: () => Promise<Feedback>) {
    setBusy(action);
    setFeedback(null);
    let result: Feedback;
    try {
      result = await task();
    } catch (err) {
      console.warn("[export]", action, err);
      result = {
        tone: "error",
        code: action === "zip" ? "ZIP_FAILED" : action === "rich" ? "RICH_FAILED" : "COPY_FAILED",
      };
    }
    if (!mountedRef.current) return;
    setBusy(null);
    setFeedback(result);
  }

  function handleCopyText(kind: "text" | "markdown") {
    const text =
      kind === "text"
        ? questionsToPlainText(questions, rawText, figureMark)
        : questionsToMarkdown(questions, rawText, figureMark);
    void run(kind, async () => {
      await copyText(text);
      return { tone: "ok", key: "copied" };
    });
  }

  function handleCopyRich() {
    if (!canCopyRich()) {
      setFeedback({ tone: "error", code: "RICH_UNSUPPORTED" });
      return;
    }
    // 必须在点击事件里同步调用 clipboard.write（Safari 的要求），HTML 以 Promise 传入
    const html = buildHtml();
    const text = questionsToPlainText(questions, rawText, figureMark);
    void run("rich", async () => {
      await copyRich(html, text);
      return { tone: "ok", key: "copied" };
    });
  }

  function handleDownloadAll() {
    void run("zip", async () => {
      const entries: ZipEntry[] = [];
      await collectFigures((qi, q, f, crop) => {
        entries.push({ name: tFig("fileName", figureFileNameParams(q, qi, f.id)), blob: crop.blob });
      });
      if (entries.length === 0) return { tone: "error", code: "NO_FIGURES" };
      downloadBlob(await buildZip(entries), t("zipName"));
      return { tone: "ok", key: "downloadStarted" };
    });
  }

  const buttonClass = "h-auto min-h-12 justify-start py-2 text-left whitespace-normal sm:min-h-9";
  const icon = (action: Action, Icon: LucideIcon) =>
    busy === action ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <Icon aria-hidden="true" />;

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t("title")} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Button
          type="button"
          variant="outline"
          className={buttonClass}
          disabled={busy !== null}
          aria-label={t("copyTextLabel")}
          onClick={() => handleCopyText("text")}
        >
          {icon("text", Type)}
          {t("copyText")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={buttonClass}
          disabled={busy !== null}
          aria-label={t("copyMarkdownLabel")}
          onClick={() => handleCopyText("markdown")}
        >
          {icon("markdown", FileCode)}
          {t("copyMarkdown")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={buttonClass}
          disabled={busy !== null}
          aria-label={t("copyRichLabel")}
          onClick={handleCopyRich}
        >
          {icon("rich", ClipboardCopy)}
          {t("copyRich")}
        </Button>
        {hasFigures && (
          <Button
            type="button"
            variant="outline"
            className={buttonClass}
            disabled={busy !== null}
            aria-label={t("downloadAllLabel")}
            onClick={handleDownloadAll}
          >
            {icon("zip", FileArchive)}
            {t("downloadAll")}
          </Button>
        )}
      </div>
      {/* 读屏软件会读出"已复制"等提示；区域一直存在，内容变化时才会被读出 */}
      <p
        role="status"
        aria-live="polite"
        className={feedback?.tone === "error" ? "min-h-5 text-sm text-destructive" : "min-h-5 text-sm text-muted-foreground"}
      >
        {busy !== null && t("working")}
        {busy === null && feedback?.tone === "ok" && t(feedback.key)}
        {busy === null && feedback?.tone === "error" && t(`errors.${feedback.code}` as const)}
      </p>
    </div>
  );
}
