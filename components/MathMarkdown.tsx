"use client";

import { Fragment, type ReactNode } from "react";
import Markdown, { type Components, type Options as MarkdownOptions } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkMath from "remark-math";
import rehypeKatex, { type Options as KatexOptions } from "rehype-katex";
import { cn } from "cn";
import { splitStem } from "@/lib/ocr/placeholders";
// KaTeX 的样式和字体；App Router 允许在任意组件中引入第三方全局 CSS
// 注意：package.json 里的 katex 版本必须和 rehype-katex 实际使用的版本一致（目前 0.16.x）。
// katex 0.17+ 改了 CSS 类名，版本不一致时样式对不上，分数线会穿过分母。
import "katex/dist/katex.min.css";

// 插件列表放在组件外，避免每次渲染都新建数组
// - remark-math：识别 $...$ 和 $$...$$
// - remark-breaks：单个换行保留为换行（题目里"已知……\n求……"不会挤成一行）
const remarkPlugins: MarkdownOptions["remarkPlugins"] = [remarkMath, remarkBreaks];

const katexOptions: KatexOptions = {
  // 公式有语法错误时，KaTeX 用红字显示该段源码，不会让整个页面出错
  // （rehype-katex 内部已固定 throwOnError: false）
  errorColor: "var(--destructive)",
  // 公式里直接写中文等字符时不在控制台输出警告
  strict: false,
};
const rehypePlugins: MarkdownOptions["rehypePlugins"] = [[rehypeKatex, katexOptions]];

/**
 * Markdown 元素的样式。项目没有 typography 插件，这里给常用元素逐个加上 Tailwind 类。
 * 每个元素只透传需要的属性（react-markdown 还会传入 hast 的 node，不能放到 DOM 上）。
 * 题目里的标题按加粗段落显示，避免和页面本身的标题层级混在一起。
 * 不启用 rehype-raw：题目文字里的 HTML 标签按普通文字处理，避免 XSS。
 */
const heading: Components["h1"] = ({ children }) => <p className="my-2 font-semibold">{children}</p>;

const components: Components = {
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc pl-6">{children}</ul>,
  ol: ({ children, start }) => (
    <ol className="my-2 list-decimal pl-6" start={start}>
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="my-0.5">{children}</li>,
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-4 pl-3 text-muted-foreground">{children}</blockquote>,
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 text-[0.9em]">{children}</code>,
  pre: ({ children }) => <pre className="my-2 overflow-x-auto rounded bg-muted p-2">{children}</pre>,
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="border-collapse">{children}</table>
    </div>
  ),
  // 表格列的对齐方式由 react-markdown 通过 style 传入
  th: ({ children, style }) => (
    <th className="border px-2 py-1 font-semibold" style={style}>
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td className="border px-2 py-1" style={style}>
      {children}
    </td>
  ),
  hr: () => <hr className="my-3" />,
  // 题目里的链接在新标签页打开，并且不把本站地址传给对方
  a: ({ children, href, title }) => (
    <a
      href={href}
      title={title}
      className="text-primary underline underline-offset-2"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
};

/**
 * 不渲染 Markdown 图片：题目中的图形统一用 {{figure:id}} 占位符；
 * 另外避免编辑时输入的 ![](外部网址) 让浏览器去请求外部图片。
 */
const disallowedElements = ["img"];

interface MathMarkdownProps {
  /** Markdown + LaTeX 源码，可以包含 {{figure:id}} 占位符 */
  source: string;
  /** 把占位符渲染成图形组件；不传时占位符直接忽略 */
  renderFigure?: (id: string, index: number) => ReactNode;
  className?: string;
}

/** 只渲染 Markdown + 公式，不处理占位符 */
function MarkdownBlock({ text }: { text: string }) {
  return (
    <Markdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={components}
      disallowedElements={disallowedElements}
      unwrapDisallowed
    >
      {text}
    </Markdown>
  );
}

/**
 * Markdown + 公式 + 图形占位符渲染。
 * 先按 {{figure:id}} 把源码拆成文字段和图形段：文字段交给 react-markdown 渲染，
 * 图形段交给 renderFigure 渲染成 React 组件。全程不拼接 HTML 字符串。
 */
export default function MathMarkdown({ source, renderFigure, className }: MathMarkdownProps) {
  const segments = splitStem(source);
  let figureIndex = 0;

  return (
    <div
      className={cn(
        "min-w-0 leading-relaxed break-words",
        // 独立公式太宽时横向滚动，不撑破手机屏幕
        "[&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1",
        className,
      )}
    >
      {segments.map((segment, i) =>
        segment.kind === "text" ? (
          <MarkdownBlock key={i} text={segment.text} />
        ) : (
          <Fragment key={i}>{renderFigure?.(segment.id, figureIndex++)}</Fragment>
        ),
      )}
    </div>
  );
}
