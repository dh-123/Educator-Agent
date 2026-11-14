"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import { Crop, Download, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useCroppedFigure } from "@/components/FigureCropProvider";
import type { Figure } from "@/lib/ocr/types";

/** 图形的操作，由 QuestionCard 提供 */
export interface FigureActions {
  /** 打开"调整"弹窗（bbox 为 null 时用于手动框选） */
  onAdjust: (id: string) => void;
  /** 删除图形（同时删掉占位符），不需要确认，可以用"恢复识别结果"找回 */
  onDelete: (id: string) => void;
  /** 下载 PNG 的文件名，如 Q3_Figure1.png / 第3题_图1.png */
  fileName: (id: string) => string;
}

interface FigureImageProps {
  /** 占位符或选项引用的图形 id */
  id: string;
  /** 在本题 figures 中找到的图形；找不到时为 undefined */
  figure: Figure | undefined;
  actions: FigureActions;
  /** 选项网格里的格子较窄：操作按钮只显示图标 */
  compact?: boolean;
  className?: string;
}

/** 图形显示的最小宽度：原图上很小的图（如选项里的小图）也能看清 */
const MIN_DISPLAY_REM = 5;
/** 图形显示的最大高度：很高的图不会占满整屏 */
const MAX_DISPLAY_HEIGHT_REM = 28;

/**
 * 图形在题目卡片中的显示宽度（CSS 值），让图形与文字的大小比例和原图一致：
 * 图形占原图宽度的比例 = 图形占题目卡片宽度的比例。
 * - 100cqw 是最近的 @container（题目卡片，或编辑模式下的预览区）的内容宽度，所以选项格子里的图也按整张卡片计算
 * - 至少 MIN_DISPLAY_REM，不超过所在容器的宽度，高度不超过 MAX_DISPLAY_HEIGHT_REM（按宽高比换算成宽度上限）
 * 点击图形仍可放大查看。
 */
function figureDisplayWidth(pageWidthRatio: number, width: number, height: number): string {
  const percent = (pageWidthRatio * 100).toFixed(2);
  const maxByHeight = ((MAX_DISPLAY_HEIGHT_REM * width) / height).toFixed(2);
  return `min(100%, max(${MIN_DISPLAY_REM}rem, ${percent}cqw), ${maxByHeight}rem)`;
}

/**
 * 题目中的一个图形：从高清版裁剪出的图片（点击放大）+ 调整 / 删除 / 下载 PNG 按钮。
 * - bbox 为 null：显示规格规定的提示，点击打开手动框选
 * - id 在 figures 中找不到：提示找不到这个图形（例如编辑时把占位符的 id 改错了）
 */
export default function FigureImage({ id, figure, actions, compact = false, className }: FigureImageProps) {
  const t = useTranslations("Result");
  const tFig = useTranslations("Figures");
  const [zoomed, setZoomed] = useState(false);
  const crop = useCroppedFigure(figure?.bbox, figure?.manual === true);

  const boxClass =
    "flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed p-3 text-center text-sm";

  if (!figure) {
    return (
      <div
        role="img"
        aria-label={t("figureMissing", { id })}
        className={cn("my-2", boxClass, "border-destructive/50 text-destructive", className)}
      >
        {t("figureMissing", { id })}
      </div>
    );
  }

  const label = t("figureLabel", { id });
  // 说明来自模型，保持题目原文语言，不翻译
  const alt = figure.description ? t("figureWithDescription", { id, description: figure.description }) : label;

  /** 操作按钮：窄格子里只显示图标（文字作为 aria-label 和 title） */
  const actionClass = compact ? "size-10 sm:size-8" : "h-10 px-3 sm:h-8";
  const ready = crop?.status === "ready" ? crop : null;
  const displayWidth = ready ? figureDisplayWidth(ready.pageWidthRatio, ready.width, ready.height) : undefined;
  const actionBar = (
    <div className={cn("flex flex-wrap justify-center gap-1.5", compact && "gap-1")}>
      <Button
        type="button"
        variant="outline"
        size={compact ? "icon" : "default"}
        className={actionClass}
        aria-label={tFig("adjustLabel", { id })}
        title={compact ? tFig("adjust") : undefined}
        onClick={() => actions.onAdjust(id)}
      >
        <Crop aria-hidden="true" />
        {!compact && tFig("adjust")}
      </Button>
      <Button
        type="button"
        variant="outline"
        size={compact ? "icon" : "default"}
        className={actionClass}
        aria-label={tFig("deleteLabel", { id })}
        title={compact ? tFig("delete") : undefined}
        onClick={() => actions.onDelete(id)}
      >
        <Trash2 aria-hidden="true" />
        {!compact && tFig("delete")}
      </Button>
      {ready && (
        // 下载用 <a download>：裁剪结果已经是浏览器内存中的 PNG，不需要再生成
        <a
          href={ready.url}
          download={actions.fileName(id)}
          className={cn(buttonVariants({ variant: "outline", size: compact ? "icon" : "default" }), actionClass)}
          aria-label={tFig("downloadLabel", { id })}
          title={compact ? tFig("download") : undefined}
        >
          <Download aria-hidden="true" />
          {!compact && tFig("download")}
        </a>
      )}
    </div>
  );

  // bbox 为 null：整个占位框是按钮，点击后手动框选
  if (!crop) {
    return (
      <div className={cn("my-2 flex flex-col gap-2", className)}>
        <button
          type="button"
          className={cn(
            boxClass,
            "cursor-pointer bg-muted/30 text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50",
          )}
          aria-label={tFig("selectManuallyLabel", { id })}
          onClick={() => actions.onAdjust(id)}
        >
          <span className="font-medium text-foreground">{label}</span>
          <span>{t("figureNotLocated")}</span>
        </button>
        {actionBar}
      </div>
    );
  }

  return (
    <figure className={cn("my-2 flex min-w-0 flex-col items-center gap-2", className)}>
      {crop.status === "loading" && (
        <div role="status" className={cn(boxClass, "animate-pulse bg-muted/50 text-muted-foreground")}>
          {tFig("cropping")}
        </div>
      )}
      {crop.status === "error" && (
        <div role="alert" className={cn(boxClass, "border-destructive/50 text-destructive")}>
          {tFig("cropFailed")}
        </div>
      )}
      {ready && (
        <>
          <button
            type="button"
            className="max-w-full cursor-zoom-in rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            style={{ width: displayWidth }}
            aria-label={tFig("zoomLabel", { id })}
            onClick={() => setZoomed(true)}
          >
            {/* 裁剪结果是浏览器内存中的 blob 地址，next/image 的优化对它不适用，所以使用原生 img */}
            {/* 宽度由外层按钮决定（与原图比例一致），高度按图片自身宽高比自动计算，不会变形 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={ready.url}
              alt={alt}
              width={ready.width}
              height={ready.height}
              className="block h-auto w-full rounded-md border bg-white"
            />
          </button>
          <Dialog open={zoomed} onOpenChange={setZoomed}>
            <DialogContent closeLabel={tFig("close")} className="max-h-[92dvh] gap-3 overflow-auto sm:max-w-[min(92vw,80rem)]">
              <DialogTitle>{label}</DialogTitle>
              {figure.description && <DialogDescription>{figure.description}</DialogDescription>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={ready.url}
                alt={alt}
                width={ready.width}
                height={ready.height}
                className="mx-auto block h-auto max-h-[78dvh] w-auto max-w-full bg-white object-contain"
              />
            </DialogContent>
          </Dialog>
        </>
      )}
      {actionBar}
    </figure>
  );
}
