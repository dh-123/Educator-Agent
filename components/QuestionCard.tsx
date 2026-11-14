"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import FigureImage, { type FigureActions } from "@/components/FigureImage";
import MathMarkdown from "@/components/MathMarkdown";
import { deleteFigure, figureFileNameParams, unplacedFigures } from "@/lib/ocr/figures";
import type { Figure, Question, QuestionOption } from "@/lib/ocr/types";

/** 编辑框样式：手机上字号 16px，避免 iOS Safari 聚焦时自动放大页面 */
const textareaClass =
  "w-full min-h-20 resize-y rounded-md border border-input bg-transparent px-3 py-2 font-mono text-base leading-relaxed outline-none field-sizing-content focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:text-sm";

/**
 * 题目内容（题干 + 漏放的图形 + 选项），查看模式和编辑模式的预览共用。
 */
function QuestionBody({ question, actions }: { question: Question; actions: FigureActions }) {
  const figures = new Map<string, Figure>(question.figures.map((f) => [f.id, f]));
  const options = question.options ?? [];

  const renderFigure = (id: string) => <FigureImage id={id} figure={figures.get(id)} actions={actions} />;

  // 模型（或用户编辑时）漏放了占位符的图形，补显示在题干末尾，不会丢失
  const leftover = unplacedFigures(question);

  // 只要有一个选项是图形，就用网格排列（手机 2×2，宽的卡片 1×4）
  const figureOptions = options.some((opt) => opt.figureId);

  return (
    <div className="flex flex-col gap-3">
      <MathMarkdown source={question.stem} renderFigure={renderFigure} />
      {leftover.map((f, i) => (
        <FigureImage key={`${f.id}-${i}`} id={f.id} figure={f} actions={actions} />
      ))}

      {options.length > 0 &&
        (figureOptions ? (
          <ol className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
            {options.map((opt, i) => (
              <li key={i} className="flex min-w-0 flex-col gap-1 rounded-md border p-2">
                <span className="font-medium">{opt.label}</span>
                {opt.figureId && (
                  <FigureImage
                    id={opt.figureId}
                    figure={figures.get(opt.figureId)}
                    actions={actions}
                    compact
                    className="my-0"
                  />
                )}
                {opt.text && <MathMarkdown source={opt.text} renderFigure={renderFigure} />}
              </li>
            ))}
          </ol>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {options.map((opt, i) => (
              <li key={i} className="flex min-w-0 gap-2">
                <span className="shrink-0 font-medium">{opt.label}.</span>
                <MathMarkdown source={opt.text} renderFigure={renderFigure} className="flex-1" />
              </li>
            ))}
          </ol>
        ))}
    </div>
  );
}

interface QuestionCardProps {
  /** 当前（可能已编辑过的）题目 */
  question: Question;
  /** 识别返回的原始题目，用于"恢复识别结果" */
  original: Question;
  /** 在结果中的序号（从 0 开始），模型没给题号时用来生成名称 */
  index: number;
  onChange: (next: Question) => void;
  /** 打开"调整图形"弹窗（弹窗在 Workspace 中，需要高清原图） */
  onEditFigure: (figureId: string) => void;
}

/**
 * 单题卡片：题号、题型标签、题干（Markdown + 公式 + 图形）、选项。
 * 编辑模式直接修改 Markdown 源码，宽屏时右侧实时预览，窄屏时预览在下方。
 * 修改实时写回 Workspace 的状态，所以切换语言、收起编辑都不会丢失。
 */
export default function QuestionCard({ question, original, index, onChange, onEditFigure }: QuestionCardProps) {
  const t = useTranslations("Result");
  const tFig = useTranslations("Figures");
  const [editing, setEditing] = useState(false);
  const fieldId = useId();

  const name = question.number ?? String(index + 1);
  const edited = question !== original;
  const sampleFigureId = question.figures[0]?.id;

  // 图形的操作：调整交给 Workspace 的弹窗；删除直接生成新的题目对象（算作"已修改"）
  const figureActions: FigureActions = {
    onAdjust: onEditFigure,
    onDelete: (id) => onChange(deleteFigure(question, id)),
    // 文件名与"下载全部图片"共用同一套参数（题号 + 图形在本题中的顺序）
    fileName: (id) => tFig("fileName", figureFileNameParams(question, index, id)),
  };

  function updateOption(i: number, patch: Partial<QuestionOption>) {
    onChange({
      ...question,
      options: question.options?.map((opt, j) => (j === i ? { ...opt, ...patch } : opt)),
    });
  }

  return (
    <article aria-label={t("questionLabel", { name })} className="@container flex flex-col gap-3 rounded-lg border p-4">
      <header className="flex flex-wrap items-center gap-2">
        {question.number && <span className="text-base font-semibold">{question.number}</span>}
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{t(`types.${question.type}` as const)}</span>
        {edited && <span className="text-xs text-muted-foreground">{t("edited")}</span>}
        <div className="ml-auto flex gap-2">
          {editing && (
            <Button
              type="button"
              variant="outline"
              className="h-10 px-3 sm:h-8"
              disabled={!edited}
              aria-label={t("restoreLabel", { name })}
              onClick={() => onChange(original)}
            >
              {t("restore")}
            </Button>
          )}
          <Button
            type="button"
            variant={editing ? "default" : "outline"}
            className="h-10 px-3 sm:h-8"
            aria-label={editing ? t("doneLabel", { name }) : t("editLabel", { name })}
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? t("done") : t("edit")}
          </Button>
        </div>
      </header>

      {editing ? (
        <div className="grid gap-4 @lg:grid-cols-2">
          {/* 左边（窄屏时上方）：Markdown 源码 */}
          <div className="flex min-w-0 flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              {t("editHint")}
              {sampleFigureId && <> {t("editFigureHint", { placeholder: `{{figure:${sampleFigureId}}}` })}</>}
            </p>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${fieldId}-stem`} className="text-sm font-medium">
                {t("stemLabel")}
              </label>
              <textarea
                id={`${fieldId}-stem`}
                className={textareaClass}
                rows={6}
                spellCheck={false}
                value={question.stem}
                onChange={(e) => onChange({ ...question, stem: e.target.value })}
              />
            </div>
            {question.options?.map((opt, i) => (
              <div key={i} className="flex flex-col gap-1">
                <label htmlFor={`${fieldId}-opt-${i}`} className="text-sm font-medium">
                  {t("optionLabel", { label: opt.label })}
                </label>
                <textarea
                  id={`${fieldId}-opt-${i}`}
                  className={textareaClass}
                  rows={2}
                  spellCheck={false}
                  value={opt.text}
                  onChange={(e) => updateOption(i, { text: e.target.value })}
                />
              </div>
            ))}
          </div>

          {/* 右边（窄屏时下方）：实时预览 */}
          <section aria-label={t("preview")} className="@container min-w-0 rounded-md border bg-muted/20 p-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">{t("preview")}</p>
            <QuestionBody question={question} actions={figureActions} />
          </section>
        </div>
      ) : (
        <QuestionBody question={question} actions={figureActions} />
      )}
    </article>
  );
}
