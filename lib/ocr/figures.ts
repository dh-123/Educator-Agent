// 图形的增、删、改（阶段 6 的手动修正）。
// 只生成新的 Question 对象，不修改传入的对象：Workspace 按引用比较判断题目是否改过（"已修改"、"恢复识别结果"）。
// 所有修改只更新前端状态，不重新调用 OCR。

import { figureIdsInText, placeholderFor, removePlaceholders } from "@/lib/ocr/placeholders";
import type { Figure, Question } from "@/lib/ocr/types";

type Bbox = NonNullable<Figure["bbox"]>;

/** 新增图形放在哪里：题干末尾，或作为第 index 个选项的图形 */
export type FigurePlacement = { kind: "stem" } | { kind: "option"; index: number };

/**
 * 生成整个结果里都没用过的图形 id（f1、f2…）。
 * 模型偶尔给出重复的 id，不影响显示（每道题只在自己的 figures 里查找），新 id 只需避开所有已有的。
 */
export function nextFigureId(questions: Question[]): string {
  const used = new Set(questions.flatMap((q) => q.figures.map((f) => f.id)));
  let n = used.size + 1;
  for (const id of used) {
    const match = /^f(\d+)$/.exec(id);
    if (match) n = Math.max(n, Number(match[1]) + 1);
  }
  while (used.has(`f${n}`)) n++;
  return `f${n}`;
}

/** 修改某个图形的框（用户手动调整），标记为手动框选：之后裁剪时不加边距、不去白边 */
export function setFigureBbox(question: Question, figureId: string, bbox: Bbox): Question {
  return {
    ...question,
    figures: question.figures.map((f) => (f.id === figureId ? { ...f, bbox, manual: true } : f)),
  };
}

/**
 * 删除图形：从 figures 中移除，同时删掉题干和选项文字里的占位符，以及选项对它的引用，
 * 不会留下"找不到图形"的提示框。可以用"恢复识别结果"找回。
 */
export function deleteFigure(question: Question, figureId: string): Question {
  return {
    ...question,
    stem: removePlaceholders(question.stem, figureId),
    options: question.options?.map((opt) => {
      const text = removePlaceholders(opt.text, figureId);
      if (opt.figureId !== figureId) return text === opt.text ? opt : { ...opt, text };
      // 去掉选项对这个图形的引用（在新对象上删除，不改动原对象）
      const next = { ...opt, text };
      delete next.figureId;
      return next;
    }),
    figures: question.figures.filter((f) => f.id !== figureId),
  };
}

/**
 * 添加一个遗漏的图形（用户手动框选）。
 * - 放在题干末尾：在题干最后另起一段插入占位符
 * - 作为选项的图形：设置该选项的 figureId；如果它原来已经指向别的图形，那个图形仍保留在 figures 中，
 *   会作为"没有放置位置的图形"显示在题干末尾，不会丢失
 */
export function addFigure(question: Question, figure: Figure, placement: FigurePlacement): Question {
  const figures = [...question.figures, figure];
  if (placement.kind === "option" && question.options?.[placement.index]) {
    return {
      ...question,
      figures,
      options: question.options.map((opt, i) => (i === placement.index ? { ...opt, figureId: figure.id } : opt)),
    };
  }
  const stem = question.stem.trimEnd();
  return {
    ...question,
    figures,
    stem: stem ? `${stem}\n\n${placeholderFor(figure.id)}` : placeholderFor(figure.id),
  };
}

/**
 * 下载文件名里用的题号：去掉文件名中不允许的字符和空白；模型没给题号时用序号（从 1 开始）。
 * 例如 "(2)" 保留为 "(2)"，"3." 变成 "3"。
 */
export function questionFileLabel(question: Question, index: number): string {
  const cleaned = (question.number ?? "")
    .replace(/[\\/:*?"<>|\s]+/g, "")
    .replace(/[.。]+$/, "");
  return cleaned || String(index + 1);
}

/**
 * 图形文件名（Figures.fileName）的参数：题号 + 图号。
 * 图号是图形在本题 figures 中的顺序（从 1 开始）。单张下载和"下载全部图片"共用，保证两边文件名一致。
 */
export function figureFileNameParams(question: Question, index: number, figureId: string) {
  return {
    question: questionFileLabel(question, index),
    figure: question.figures.findIndex((f) => f.id === figureId) + 1,
  };
}

/**
 * 题干和选项里都没有放置位置的图形（模型或用户编辑时漏放了占位符）。
 * 页面显示和复制导出都把它们放在题干末尾，不会丢失。
 */
export function unplacedFigures(question: Question): Figure[] {
  const used = figureIdsInText(question.stem);
  for (const opt of question.options ?? []) {
    if (opt.figureId) used.add(opt.figureId);
    for (const id of figureIdsInText(opt.text)) used.add(id);
  }
  return question.figures.filter((f) => !used.has(f.id));
}
