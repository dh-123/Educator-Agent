// 复制为富文本（阶段 7）：生成粘贴到 Word / WPS 用的 HTML。
// - 公式保留 LaTeX 源码（Word 不能显示 KaTeX 渲染出的 HTML，用户确认的方案）
// - 图片以 base64 data URL 内嵌，大小按图形在原图中占的宽度比例换算到 Word 的页面宽度
// - 所有文字都经过转义；题目里的 HTML 标签按普通文字输出（与页面显示一样，不渲染原始 HTML）

import { parseMarkdown, type MdNode } from "@/lib/export/text";
import { unplacedFigures } from "@/lib/ocr/figures";
import { splitStem } from "@/lib/ocr/placeholders";
import type { Question } from "@/lib/ocr/types";

/** 一个已裁剪好的图形 */
export interface HtmlFigure {
  /** data:image/png;base64,... */
  src: string;
  /** 裁剪图的像素尺寸，用来保持宽高比 */
  width: number;
  height: number;
  /** 图形宽度占原图宽度的比例（0–1） */
  pageWidthRatio: number;
  alt: string;
}

export interface HtmlExportOptions {
  /** 找不到图形、图形没有位置或裁剪失败时显示的文字标记：[Figure] / [图] */
  figureMark: string;
  /** 按题目序号和图形 id 取已裁剪好的图形；没有时返回 null */
  getFigure: (questionIndex: number, figureId: string) => HtmlFigure | null;
}

/**
 * Word 页面（A4 / Letter，默认页边距）正文宽度约 16 cm ≈ 605 px（96 dpi）。
 * 图形宽度 = 图形占原图宽度的比例 × 正文宽度，与网页上的显示规则一致（见 FigureImage）：
 * 至少 80px（5rem），高度最多 448px（28rem）。
 */
const PAGE_TEXT_WIDTH_PX = 605;
const MIN_FIGURE_WIDTH_PX = 80;
const MAX_FIGURE_HEIGHT_PX = 448;
/** 选项网格每行 2 格，每格最多这么宽 */
const OPTION_CELL_WIDTH_PX = 290;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 文字里的换行显示为换行（页面显示用了 remark-breaks，这里保持一致） */
function escapeWithBreaks(text: string): string {
  return escapeHtml(text).replace(/\n/g, "<br>");
}

/** 只保留 http(s) 链接，避免 javascript: 之类的地址 */
function safeUrl(url: string | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

function childrenToHtml(node: MdNode): string {
  return (node.children ?? []).map(nodeToHtml).join("");
}

/** 语法树 → HTML。只输出 Word 能识别的基本标签 */
function nodeToHtml(node: MdNode): string {
  switch (node.type) {
    case "text":
    case "html":
      return escapeWithBreaks(node.value ?? "");
    case "inlineMath":
      return escapeHtml(`$${node.value ?? ""}$`);
    case "math":
      return `<p>${escapeWithBreaks(`$$${node.value ?? ""}$$`)}</p>`;
    case "inlineCode":
      return `<code>${escapeHtml(node.value ?? "")}</code>`;
    case "code":
      return `<pre>${escapeHtml(node.value ?? "")}</pre>`;
    case "break":
      return "<br>";
    case "image":
      return escapeHtml(node.alt ?? "");
    case "thematicBreak":
      return "<hr>";
    case "paragraph":
      return `<p>${childrenToHtml(node)}</p>`;
    case "heading":
      return `<p><b>${childrenToHtml(node)}</b></p>`;
    case "strong":
      return `<b>${childrenToHtml(node)}</b>`;
    case "emphasis":
      return `<i>${childrenToHtml(node)}</i>`;
    case "delete":
      return `<s>${childrenToHtml(node)}</s>`;
    case "link": {
      const url = safeUrl(node.url);
      return url ? `<a href="${escapeHtml(url)}">${childrenToHtml(node)}</a>` : childrenToHtml(node);
    }
    case "blockquote":
      return `<blockquote>${childrenToHtml(node)}</blockquote>`;
    case "list": {
      const items = (node.children ?? []).map((item) => `<li>${childrenToHtml(item)}</li>`).join("");
      if (!node.ordered) return `<ul>${items}</ul>`;
      return node.start && node.start !== 1 ? `<ol start="${node.start}">${items}</ol>` : `<ol>${items}</ol>`;
    }
    case "table": {
      const rows = (node.children ?? []).map((row, r) => {
        const tag = r === 0 ? "th" : "td";
        const cells = (row.children ?? [])
          .map((cell) => `<${tag} style="border:1px solid #999;padding:2pt 6pt">${childrenToHtml(cell)}</${tag}>`)
          .join("");
        return `<tr>${cells}</tr>`;
      });
      return `<table style="border-collapse:collapse">${rows.join("")}</table>`;
    }
    default:
      return childrenToHtml(node);
  }
}

/** 图形在 Word 中的显示尺寸（像素），保持宽高比 */
function figureSize(figure: HtmlFigure, maxWidth: number): { width: number; height: number } {
  const byPage = figure.pageWidthRatio * PAGE_TEXT_WIDTH_PX;
  const byHeight = (MAX_FIGURE_HEIGHT_PX * figure.width) / figure.height;
  const width = Math.round(Math.min(maxWidth, Math.max(MIN_FIGURE_WIDTH_PX, byPage), byHeight));
  return { width, height: Math.round((width * figure.height) / figure.width) };
}

function figureToHtml(figure: HtmlFigure | null, figureMark: string, maxWidth = PAGE_TEXT_WIDTH_PX): string {
  if (!figure) return escapeHtml(figureMark);
  const { width, height } = figureSize(figure, maxWidth);
  return `<img src="${figure.src}" width="${width}" height="${height}" alt="${escapeHtml(figure.alt)}">`;
}

/** 一段源码（可能含占位符）→ HTML；图形单独成段（与页面显示一样） */
function textToHtml(source: string, renderFigure: (id: string) => string): string {
  return splitStem(source)
    .map((segment) =>
      segment.kind === "figure" ? `<p>${renderFigure(segment.id)}</p>` : childrenToHtml(parseMarkdown(segment.text)),
    )
    .join("");
}

/** 把前缀（题号、选项标签）放进第一段的开头，不单独占一行 */
function withPrefix(html: string, prefixHtml: string): string {
  if (html.startsWith("<p>")) return `<p>${prefixHtml}${html.slice(3)}`;
  return `<p>${prefixHtml}</p>${html}`;
}

function questionToHtml(question: Question, index: number, options: HtmlExportOptions): string {
  const { figureMark, getFigure } = options;
  const renderFigure = (id: string, maxWidth?: number) => figureToHtml(getFigure(index, id), figureMark, maxWidth);

  let html = textToHtml(question.stem, renderFigure);
  if (question.number) html = withPrefix(html, `<b>${escapeHtml(question.number)}</b>&nbsp;`);
  // 没有放置位置的图形补在题干末尾（与页面显示一致）
  for (const figure of unplacedFigures(question)) html += `<p>${renderFigure(figure.id)}</p>`;

  const opts = question.options ?? [];
  if (opts.some((opt) => opt.figureId)) {
    // 选项是图形：用无边框表格排成每行 2 格
    const cells = opts.map((opt) => {
      const label = `<b>${escapeHtml(opt.label)}</b>`;
      const figure = opt.figureId ? `<br>${renderFigure(opt.figureId, OPTION_CELL_WIDTH_PX)}` : "";
      const text = opt.text.trim() ? textToHtml(opt.text, (id) => renderFigure(id, OPTION_CELL_WIDTH_PX)) : "";
      return `<td style="vertical-align:top;padding:4pt 12pt 4pt 0">${label}${figure}${text}</td>`;
    });
    const rows: string[] = [];
    for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>${cells.slice(i, i + 2).join("")}</tr>`);
    html += `<table style="border-collapse:collapse">${rows.join("")}</table>`;
  } else {
    for (const opt of opts) {
      html += withPrefix(textToHtml(opt.text, renderFigure), `${escapeHtml(opt.label)}.&nbsp;`);
    }
  }
  return `<div>${html}</div>`;
}

/**
 * 复制为富文本的 HTML。questions 为空时输出识别原文（保留换行）。
 * 带上 charset，避免 Windows 上的 Word 把中文识别成乱码。
 */
export function questionsToHtml(questions: Question[], rawText: string, options: HtmlExportOptions): string {
  const body =
    questions.length === 0
      ? `<p>${escapeWithBreaks(rawText.trim())}</p>`
      : questions.map((q, i) => questionToHtml(q, i, options)).join("<p>&nbsp;</p>");
  return `<meta charset="utf-8"><div>${body}</div>`;
}
