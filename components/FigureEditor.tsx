"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import ReactCrop, { type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCroppedFigure, useHdImage } from "@/components/FigureCropProvider";
import {
  FIGURE_PADDING_RATIO,
  bboxToPercent,
  bboxToPixelRect,
  percentToBbox,
  pixelRectToPercent,
} from "@/lib/image/cropFigure";
import { addFigure, nextFigureId, setFigureBbox, type FigurePlacement } from "@/lib/ocr/figures";
import type { Question } from "@/lib/ocr/types";

/** 弹窗要做的事：调整某道题的某个图形，或添加一个遗漏的图形 */
export type FigureEditorTarget = { mode: "adjust"; questionIndex: number; figureId: string } | { mode: "add" };

/** 选框最小尺寸（屏幕像素），避免误触后选框缩成一个点 */
const MIN_CROP_PX = 8;

const selectClass =
  "h-10 w-full rounded-md border border-input bg-transparent px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8 sm:text-sm";

interface FigureEditorProps {
  target: FigureEditorTarget | null;
  open: boolean;
  questions: Question[];
  onOpenChange: (open: boolean) => void;
  /** 关闭动画结束后调用，用来清空 target */
  onClosed: () => void;
  /** 确认后返回修改过的题目（只更新前端状态，不重新识别） */
  onSave: (questionIndex: number, next: Question) => void;
}

/**
 * 调整 / 添加图形框的弹窗：在高清原图上用 react-image-crop 画自由比例的矩形。
 * - 调整：初始选区就是现在看到的裁剪范围（模型的框自动收紧后的范围）
 * - 添加：先画框，再选择归属哪道题、放在题干末尾还是作为某个选项的图形
 * 确认后框被标记为手动框选，裁剪时不再加边距，用户框多大就裁多大。
 */
export default function FigureEditor({ target, open, questions, onOpenChange, onClosed, onSave }: FigureEditorProps) {
  const t = useTranslations("Figures");

  return (
    <Dialog
      open={open && target !== null}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) onClosed();
      }}
    >
      <DialogContent closeLabel={t("close")} className="max-h-[94dvh] overflow-y-auto sm:max-w-3xl">
        {target && (
          <EditorForm
            // 每次打开都重新初始化选区和选项
            key={target.mode === "adjust" ? `adjust-${target.questionIndex}-${target.figureId}` : "add"}
            target={target}
            questions={questions}
            onSave={(index, next) => {
              onSave(index, next);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditorForm({
  target,
  questions,
  onSave,
}: {
  target: FigureEditorTarget;
  questions: Question[];
  onSave: (questionIndex: number, next: Question) => void;
}) {
  const t = useTranslations("Figures");
  const tCropper = useTranslations("Cropper");
  const tResult = useTranslations("Result");
  const fieldId = useId();
  const hd = useHdImage();

  const adjusting = target.mode === "adjust" ? target : null;
  const figure = adjusting ? questions[adjusting.questionIndex]?.figures.find((f) => f.id === adjusting.figureId) : undefined;
  // 和结果里显示的图形共用缓存，已经裁剪好的话直接拿到实际裁剪范围
  const current = useCroppedFigure(figure?.bbox, figure?.manual === true);

  const [crop, setCrop] = useState<PercentCrop | undefined>(() => {
    if (!figure?.bbox || !hd) return undefined;
    let rect;
    if (current?.status === "ready") rect = pixelRectToPercent(current.rect, hd.width, hd.height);
    else if (figure.manual) rect = bboxToPercent(figure.bbox);
    else rect = pixelRectToPercent(bboxToPixelRect(figure.bbox, hd.width, hd.height, FIGURE_PADDING_RATIO), hd.width, hd.height);
    return { unit: "%", ...rect };
  });
  const [questionIndex, setQuestionIndex] = useState(adjusting?.questionIndex ?? 0);
  // "stem" 或 "option:<序号>"
  const [placementValue, setPlacementValue] = useState("stem");

  if (!hd) return null;

  const question = questions[questionIndex];
  const options = question?.options ?? [];
  // 换了题目后，原来选的选项可能不存在了，这时按"题干末尾"处理
  const optionIndex = placementValue.startsWith("option:") ? Number(placementValue.slice(7)) : -1;
  const placement: FigurePlacement =
    optionIndex >= 0 && optionIndex < options.length ? { kind: "option", index: optionIndex } : { kind: "stem" };

  const bbox = crop ? percentToBbox(crop) : null;

  function save() {
    if (!bbox || !question) return;
    if (adjusting) {
      onSave(adjusting.questionIndex, setFigureBbox(question, adjusting.figureId, bbox));
    } else {
      onSave(questionIndex, addFigure(question, { id: nextFigureId(questions), bbox, manual: true }, placement));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{adjusting ? t("editor.adjustTitle", { id: adjusting.figureId }) : t("editor.addTitle")}</DialogTitle>
        <DialogDescription>{t("editor.instructions")}</DialogDescription>
        {/* 说明来自模型，保持题目原文语言 */}
        {figure?.description && <p className="text-xs text-muted-foreground">{figure.description}</p>}
      </DialogHeader>

      <div className="flex items-center justify-center rounded-lg border bg-muted/30 p-2">
        <ReactCrop
          crop={crop}
          onChange={(_, percentCrop) => setCrop(percentCrop)}
          keepSelection
          minWidth={MIN_CROP_PX}
          minHeight={MIN_CROP_PX}
          ariaLabels={{
            cropArea: tCropper("aria.cropArea"),
            nwDragHandle: tCropper("aria.nwDragHandle"),
            nDragHandle: tCropper("aria.nDragHandle"),
            neDragHandle: tCropper("aria.neDragHandle"),
            eDragHandle: tCropper("aria.eDragHandle"),
            seDragHandle: tCropper("aria.seDragHandle"),
            sDragHandle: tCropper("aria.sDragHandle"),
            swDragHandle: tCropper("aria.swDragHandle"),
            wDragHandle: tCropper("aria.wDragHandle"),
          }}
        >
          {/* 高清版是浏览器内存中的 blob 地址，next/image 的优化对它不适用，所以使用原生 img */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={hd.url}
            alt={t("editor.imageAlt")}
            width={hd.width}
            height={hd.height}
            className="block h-auto max-h-[60dvh] w-auto max-w-full"
          />
        </ReactCrop>
      </div>

      {!adjusting && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${fieldId}-question`} className="text-sm font-medium">
              {t("editor.question")}
            </label>
            <select
              id={`${fieldId}-question`}
              className={selectClass}
              value={questionIndex}
              onChange={(e) => setQuestionIndex(Number(e.target.value))}
            >
              {questions.map((q, i) => (
                <option key={i} value={i}>
                  {tResult("questionLabel", { name: q.number ?? String(i + 1) })}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${fieldId}-placement`} className="text-sm font-medium">
              {t("editor.placement")}
            </label>
            <select
              id={`${fieldId}-placement`}
              className={selectClass}
              value={placement.kind === "option" ? `option:${placement.index}` : "stem"}
              onChange={(e) => setPlacementValue(e.target.value)}
            >
              <option value="stem">{t("editor.placementStem")}</option>
              {options.map((opt, i) => (
                <option key={i} value={`option:${i}`}>
                  {t("editor.placementOption", { label: opt.label })}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {!bbox && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("editor.noSelection")}
        </p>
      )}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" className="h-12 sm:h-9" />}>
          {t("editor.cancel")}
        </DialogClose>
        <Button type="button" className="h-12 sm:h-9" disabled={!bbox || !question} aria-label={t("editor.saveLabel")} onClick={save}>
          {t("editor.save")}
        </Button>
      </DialogFooter>
    </div>
  );
}
