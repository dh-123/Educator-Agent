// 题干中图形占位符 {{figure:id}} 的解析。
// 前后端通用，不依赖 React；阶段 7 的复制、导出也会用到。

/**
 * 匹配 {{figure:f1}}。
 * 对模型或用户手写时多出的空格宽松处理，如 {{ figure : f1 }}。
 * 注意：带 g 标志的正则有 lastIndex 状态，每次使用都新建一个，避免互相影响。
 */
function placeholderRegex() {
  return /\{\{\s*figure\s*:\s*([^{}\s]+)\s*\}\}/g;
}

export type StemSegment = { kind: "text"; text: string } | { kind: "figure"; id: string };

/**
 * 按占位符把题干拆成文字段和图形段，保持原来的顺序。
 * 只含空白的文字段会被丢弃。
 */
export function splitStem(source: string): StemSegment[] {
  const segments: StemSegment[] = [];
  let last = 0;
  for (const match of source.matchAll(placeholderRegex())) {
    const index = match.index ?? 0;
    const text = source.slice(last, index);
    if (text.trim()) segments.push({ kind: "text", text });
    segments.push({ kind: "figure", id: match[1] });
    last = index + match[0].length;
  }
  const rest = source.slice(last);
  if (rest.trim()) segments.push({ kind: "text", text: rest });
  return segments;
}

/** 题干中出现过的所有图形 id */
export function figureIdsInText(source: string): Set<string> {
  return new Set(Array.from(source.matchAll(placeholderRegex()), (m) => m[1]));
}

/** 把每个占位符替换成 replace(id) 返回的文字（复制 Markdown 时换成 [Figure] / [图]） */
export function replacePlaceholders(source: string, replace: (id: string) => string): string {
  return source.replace(placeholderRegex(), (_match, id: string) => replace(id));
}

/** 生成一个占位符，如 {{figure:f1}} */
export function placeholderFor(id: string): string {
  return `{{figure:${id}}}`;
}

/**
 * 删掉文字中指向某个图形的所有占位符（删除图形时用），
 * 并把因此多出来的连续空行合并成一个，去掉末尾的空白。
 */
export function removePlaceholders(source: string, id: string): string {
  let removed = false;
  const result = source.replace(placeholderRegex(), (match, matchedId: string) => {
    if (matchedId !== id) return match;
    removed = true;
    return "";
  });
  if (!removed) return source;
  return result
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}
