// 复制与导出：纯文本、Markdown（阶段 7）。
// 导出的是编辑后的题目；没有题目时（解析失败、备选引擎的结果）导出识别原文 rawText。
// 不依赖 React，只依赖 Markdown 解析器（与页面显示用的 remark-math 是同一套，公式的识别规则一致）。

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkMath from "remark-math";
import { unplacedFigures } from "@/lib/ocr/figures";
import { replacePlaceholders, splitStem } from "@/lib/ocr/placeholders";
import type { Question } from "@/lib/ocr/types";

/**
 * Markdown 语法树的节点。这里只用到几个通用字段，所以用一个结构化的小类型，
 * 不另外安装 @types/mdast。字段含义与 mdast 规范一致。
 */
export interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  ordered?: boolean | null;
  start?: number | null;
  alt?: string | null;
  url?: string;
}

// 解析器放在模块级只创建一次；parse 不运行任何转换插件，只做语法解析
const parser = unified().use(remarkParse).use(remarkMath);

/** 把 Markdown + LaTeX 源码解析成语法树（不含图形占位符的文字段） */
export function parseMarkdown(source: string): MdNode {
  return parser.parse(source) as unknown as MdNode;
}

/** 块级容器：子节点之间换行 */
const BLOCK_CONTAINERS = new Set(["root", "blockquote", "listItem"]);

/**
 * 语法树 → 纯文本：去掉 Markdown 标记（加粗、标题、链接等），公式保留 LaTeX 源码（$...$ / $$...$$）。
 * 换行原样保留（页面显示时单个换行也是换行）。
 */
function nodeToPlain(node: MdNode): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
    // 题目里的 HTML 标签不会被渲染（没有启用 rehype-raw），按普通文字导出
    case "html":
      return node.value ?? "";
    case "inlineMath":
      return `$${node.value ?? ""}$`;
    case "math":
      return `$$${node.value ?? ""}$$`;
    case "break":
      return "\n";
    case "image":
      return node.alt ?? "";
    case "thematicBreak":
      return "";
    case "list": {
      const start = node.start ?? 1;
      return (node.children ?? [])
        .map((item, i) => `${node.ordered ? `${start + i}.` : "•"} ${nodeToPlain(item)}`)
        .join("\n");
    }
    case "table":
      // 表格：一行一行输出，单元格之间用制表符分隔（粘贴到表格软件时能自动分列）
      return (node.children ?? [])
        .map((row) => (row.children ?? []).map(nodeToPlain).join("\t"))
        .join("\n");
    default: {
      const children = node.children ?? [];
      if (BLOCK_CONTAINERS.has(node.type)) {
        return children
          .map(nodeToPlain)
          .filter((text) => text !== "")
          .join("\n");
      }
      // 段落、标题、加粗、斜体、链接等：只保留其中的文字
      return children.map(nodeToPlain).join("");
    }
  }
}

/** 一段源码（可能含占位符）→ 纯文本；图形位置换成 figureMark，单独占一行 */
function textToPlain(source: string, figureMark: string): string {
  return splitStem(source)
    .map((segment) => (segment.kind === "figure" ? figureMark : nodeToPlain(parseMarkdown(segment.text))))
    .filter((text) => text.trim() !== "")
    .join("\n");
}

/** 选项的图形标记：选项本身是图形时，在选项文字后面加上标记 */
function optionParts(text: string, hasFigure: boolean, figureMark: string): string {
  return [text, hasFigure ? figureMark : ""].filter(Boolean).join(" ");
}

/**
 * 复制纯文本：题号 + 题干，每个选项一行，题与题之间空一行。
 * - 去掉 Markdown 标记，公式保留 LaTeX 源码
 * - 图形的位置写成 figureMark（[Figure] / [图]），没有放置位置的图形补在题干末尾（与页面显示一致）
 * - questions 为空时返回 rawText
 */
export function questionsToPlainText(questions: Question[], rawText: string, figureMark: string): string {
  if (questions.length === 0) return rawText.trim();
  return questions
    .map((q) => {
      const stem = textToPlain(q.stem, figureMark);
      const lines = [q.number ? `${q.number} ${stem}` : stem];
      lines.push(...unplacedFigures(q).map(() => figureMark));
      for (const opt of q.options ?? []) {
        lines.push(`${opt.label}. ${optionParts(textToPlain(opt.text, figureMark), Boolean(opt.figureId), figureMark)}`);
      }
      return lines.filter((line) => line.trim() !== "").join("\n");
    })
    .join("\n\n");
}

/**
 * 复制 Markdown：保留 Markdown + LaTeX 源码，图形占位符换成 figureMark。
 * - 题号加粗放在题干前面；选项写成列表（"- A. 选项文字"）
 * - 没有放置位置的图形补在题干末尾；选项是图形时在选项文字后面加 figureMark
 * - questions 为空时返回 rawText
 */
export function questionsToMarkdown(questions: Question[], rawText: string, figureMark: string): string {
  if (questions.length === 0) return rawText.trim();
  const mark = () => figureMark;
  return questions
    .map((q) => {
      const stem = replacePlaceholders(q.stem, mark).trim();
      const blocks = [q.number ? `**${q.number}** ${stem}` : stem];
      blocks.push(...unplacedFigures(q).map(() => figureMark));
      const options = (q.options ?? []).map(
        (opt) =>
          `- ${opt.label}. ${optionParts(replacePlaceholders(opt.text, mark).trim(), Boolean(opt.figureId), figureMark)}`,
      );
      if (options.length > 0) blocks.push(options.join("\n"));
      return blocks.filter((block) => block.trim() !== "").join("\n\n");
    })
    .join("\n\n");
}
