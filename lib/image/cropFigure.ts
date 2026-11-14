import type { Figure } from "@/lib/ocr/types";

/**
 * 从高清版图片中裁剪题目里的图形（几何图、函数图像等）。
 * 全部在浏览器内存中用 canvas 完成，不上传、不保存。
 *
 * 坐标约定：OCR 返回的 bbox 是 [x1, y1, x2, y2]，0–1000 归一化整数，相对于发送识别的整张图片。
 * 压缩版由高清版等比缩小而来（见 lib/image/compress.ts），所以同一组归一化坐标在高清版上也对得上。
 */

/** 非 null 的 bbox */
export type Bbox = NonNullable<Figure["bbox"]>;

/** 图片上的整数像素矩形 */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 裁剪结果：PNG Blob、尺寸，以及实际裁剪的范围（高清版上的像素） */
export interface CroppedFigure {
  blob: Blob;
  width: number;
  height: number;
  rect: PixelRect;
}

const BBOX_SCALE = 1000;

/**
 * 模型给出的框四周最多向外扩展的范围：整张图片宽 / 高的 3%（用户确认的方案）。
 * 只是上限，实际只扩展到属于图形的内容为止（见 findFigureRect）。
 * 模型的框常常偏紧，而图上 A、B、C 等字母标注的大小和整页有关，与图形本身大小无关，所以按整张图算。
 */
export const FIGURE_PADDING_RATIO = 0.03;

/**
 * 分析范围：模型的框四周各扩展整张图片宽 / 高的 8%。
 * 只用来判断框旁边的小块是不是一整行文字（要看到足够长的一段才能判断），裁剪结果仍不超过 3% 的上限。
 */
const ANALYSIS_PADDING_RATIO = 0.08;
/** 图形主体（坐标轴、曲线、几何图形的线条）：最长边至少为图片长边的 4%（比一个字大） */
const BODY_MIN_RATIO = 0.04;
/** 图形主体的外接矩形至少有这么大比例落在模型的框内 */
const BODY_CORE_OVERLAP = 0.3;
/** 标注（A、B、O、x、y 等）离图形的最大距离：图片长边的 1.5%，至少 8px */
const LABEL_GAP_RATIO = 0.015;
const LABEL_GAP_MIN_PX = 8;
/** 同一行相邻两块的最大水平间隔：两者中较高者高度的 0.8 倍（高度至少按长边 1% 算，照顾“一”“-”这类扁的字符） */
const LINE_GAP_RATIO = 0.8;
const LINE_MIN_HEIGHT_RATIO = 0.01;
/** 同一行相邻两块在竖直方向上至少重叠较矮者高度的 30% */
const LINE_OVERLAP_RATIO = 0.3;
/** 连成一串的小块宽度超过高度的 2.5 倍，就当作一行文字（单个标注如“B₁”“图1”比这窄） */
const TEXT_LINE_ASPECT = 2.5;
/** 一行文字至少这么大比例的宽度在模型的框内，才认为模型有意把它框进来 */
const TEXT_IN_CORE_RATIO = 0.8;
/** 像素数少于 max(4, (长边 × 0.1%)²) 的连通块当作噪点 */
const NOISE_MIN_PIXELS = 4;
const NOISE_RATIO = 0.001;
/** 估计背景亮度用的百分位：区域内大部分像素是纸张 */
const BACKGROUND_PERCENTILE = 0.8;
/** 比背景暗这么多（取两者中较大的）才算墨迹 */
const INK_DELTA_MIN = 40;
const INK_DELTA_RATIO = 0.25;
/** 几乎透明的像素视为背景 */
const TRANSPARENT_ALPHA = 16;
/** 收紧后四周保留的空白：图片长边的 0.5%，至少 4px，避免图形贴边 */
const TRIM_MARGIN_RATIO = 0.005;
const TRIM_MARGIN_MIN_PX = 4;

/**
 * 0–1000 坐标 → 高清版上的像素矩形。
 * paddingRatio 按整张图片的宽 / 高计算；结果限制在图片范围内，宽高至少 1px。
 */
export function bboxToPixelRect(bbox: Bbox, imageWidth: number, imageHeight: number, paddingRatio = 0): PixelRect {
  const padX = imageWidth * paddingRatio;
  const padY = imageHeight * paddingRatio;
  // 向外取整，宁可多裁一点，也不切掉边上的标注
  const x1 = clamp(Math.floor((bbox[0] / BBOX_SCALE) * imageWidth - padX), 0, imageWidth - 1);
  const y1 = clamp(Math.floor((bbox[1] / BBOX_SCALE) * imageHeight - padY), 0, imageHeight - 1);
  const x2 = clamp(Math.ceil((bbox[2] / BBOX_SCALE) * imageWidth + padX), x1 + 1, imageWidth);
  const y2 = clamp(Math.ceil((bbox[3] / BBOX_SCALE) * imageHeight + padY), y1 + 1, imageHeight);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** 像素矩形 → 相对于整张图片的百分比（0–100），用作手动调整时的初始选区 */
export function pixelRectToPercent(rect: PixelRect, imageWidth: number, imageHeight: number) {
  return {
    x: (rect.x / imageWidth) * 100,
    y: (rect.y / imageHeight) * 100,
    width: (rect.width / imageWidth) * 100,
    height: (rect.height / imageHeight) * 100,
  };
}

/** 0–1000 坐标 → 百分比（0–100） */
export function bboxToPercent(bbox: Bbox) {
  return {
    x: bbox[0] / 10,
    y: bbox[1] / 10,
    width: (bbox[2] - bbox[0]) / 10,
    height: (bbox[3] - bbox[1]) / 10,
  };
}

/**
 * 百分比选区（0–100）→ 0–1000 整数坐标。
 * 选区太小（换算后宽或高为 0）时返回 null。
 */
export function percentToBbox(rect: { x: number; y: number; width: number; height: number }): Bbox | null {
  const x1 = clamp(Math.round(rect.x * 10), 0, BBOX_SCALE);
  const y1 = clamp(Math.round(rect.y * 10), 0, BBOX_SCALE);
  const x2 = clamp(Math.round((rect.x + rect.width) * 10), 0, BBOX_SCALE);
  const y2 = clamp(Math.round((rect.y + rect.height) * 10), 0, BBOX_SCALE);
  return x1 < x2 && y1 < y2 ? [x1, y1, x2, y2] : null;
}

/**
 * 裁剪一个图形，输出 PNG。
 * - exact 为 false（模型给出的框）：在模型的框附近找出属于图形的内容（主体线条 + 紧挨着的标注），
 *   排除旁边的题目文字，最远不超过 3% 边距，见 findFigureRect
 * - exact 为 true（用户手动框选的框）：不加边距、不做调整，用户框多大就裁多大
 */
export async function cropFigure(
  image: CanvasImageSource,
  imageWidth: number,
  imageHeight: number,
  bbox: Bbox,
  { exact }: { exact: boolean },
): Promise<CroppedFigure> {
  const core = bboxToPixelRect(bbox, imageWidth, imageHeight, 0);
  let rect = core;
  if (!exact) {
    const area = bboxToPixelRect(bbox, imageWidth, imageHeight, ANALYSIS_PADDING_RATIO);
    const limit = bboxToPixelRect(bbox, imageWidth, imageHeight, FIGURE_PADDING_RATIO);
    const analysis = drawRegion(image, area, true);
    try {
      rect = findFigureRect(analysis, area, limit, core, imageWidth, imageHeight);
    } finally {
      releaseCanvas(analysis);
    }
  }
  const canvas = drawRegion(image, rect, false);
  try {
    const blob = await canvasToPng(canvas);
    return { blob, width: canvas.width, height: canvas.height, rect };
  } finally {
    releaseCanvas(canvas);
  }
}

/** 把原图上的一块区域按 1:1 画到新的 canvas 上（不缩放，保持高清版的清晰度） */
function drawRegion(image: CanvasImageSource, rect: PixelRect, willReadFrequently: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = rect.width;
  canvas.height = rect.height;
  const ctx = canvas.getContext("2d", { willReadFrequently });
  if (!ctx) throw new Error("canvas 2d context unavailable");
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return canvas;
}

/** canvas 坐标下的矩形，右、下为开区间 */
interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * 在分析范围（area，画在 canvas 上）内找出真正属于图形的范围，返回原图上的像素矩形。
 *
 * 1. 估计背景亮度（区域内亮度的 80 百分位），比背景明显暗的像素算“墨迹”，再把墨迹分成连通块。
 *    不要求纯白背景，所以手机照片的灰白纸张也适用。
 * 2. 图形主体：比一个字大、并且大部分落在模型的框（core）内的连通块（坐标轴、曲线、几何图形的线条）。
 * 3. 把小块（字、字母）按“同一行、间隔小”连成串。串的宽度超过高度 2.5 倍就是一行文字。
 * 4. 中心在模型的框内的小块都保留，除非它所在的那行文字大部分在框外（模型的框切到了旁边的文字）。
 * 5. 离图形不超过 LABEL_GAP 的小块是标注（A、B、O、x、y），反复加入；属于一行文字的不加。
 * 6. 结果再留一点空白，限制在 3% 边距（limit）以内。
 *
 * 框内完全没有墨迹时退回模型原来的框，交给用户手动调整。
 */
function findFigureRect(
  canvas: HTMLCanvasElement,
  area: PixelRect,
  limit: PixelRect,
  core: PixelRect,
  imageWidth: number,
  imageHeight: number,
): PixelRect {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return core;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const longEdge = Math.max(imageWidth, imageHeight);

  const ink = buildInkMask(data, width, height);
  const minPixels = Math.max(NOISE_MIN_PIXELS, Math.round((longEdge * NOISE_RATIO) ** 2));
  const blobs = findComponents(ink, width, height, minPixels);

  const toLocal = (r: PixelRect): Box => ({
    x1: r.x - area.x,
    y1: r.y - area.y,
    x2: r.x + r.width - area.x,
    y2: r.y + r.height - area.y,
  });
  const coreBox = toLocal(core);
  const limitBox = toLocal(limit);

  // 第 2 步：图形主体；其余较小的块留给后面判断
  const bodyMin = longEdge * BODY_MIN_RATIO;
  let figure: Box | null = null;
  const small: Box[] = [];
  for (const blob of blobs) {
    if (Math.max(boxWidth(blob), boxHeight(blob)) >= bodyMin) {
      if (overlapArea(blob, coreBox) >= BODY_CORE_OVERLAP * boxArea(blob)) figure = unionBox(figure, blob);
      // 大部分在框外的大块（旁边的另一个图形等）不要
    } else {
      small.push(blob);
    }
  }

  // 第 3 步：把小块连成行
  const lines = groupLines(small, longEdge * LINE_MIN_HEIGHT_RATIO);
  const isTextLine = (line: Box) => boxWidth(line) > TEXT_LINE_ASPECT * boxHeight(line);

  // 第 4 步：模型的框内的小块
  const included = new Uint8Array(small.length);
  for (let i = 0; i < small.length; i++) {
    const blob = small[i];
    const line = lines[i];
    const cx = (blob.x1 + blob.x2) / 2;
    const cy = (blob.y1 + blob.y2) / 2;
    const centerInCore = cx >= coreBox.x1 && cx < coreBox.x2 && cy >= coreBox.y1 && cy < coreBox.y2;
    const lineInCore =
      !isTextLine(line) || overlapLength(line.x1, line.x2, coreBox.x1, coreBox.x2) >= TEXT_IN_CORE_RATIO * boxWidth(line);
    if (centerInCore && lineInCore) {
      figure = unionBox(figure, blob);
      included[i] = 1;
    }
  }

  if (!figure) return core;

  // 第 5 步：紧挨图形的标注，反复加入（如“B₁”的下标、离得稍远的第二个字母）
  const labelGap = Math.max(LABEL_GAP_MIN_PX, Math.round(longEdge * LABEL_GAP_RATIO));
  let current: Box = figure;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < small.length; i++) {
      if (included[i] || isTextLine(lines[i])) continue;
      if (boxDistance(small[i], current) <= labelGap) {
        current = unionBox(current, small[i]);
        included[i] = 1;
        changed = true;
      }
    }
  }

  // 第 6 步：留白，并限制在 3% 边距以内
  const margin = Math.max(TRIM_MARGIN_MIN_PX, Math.round(longEdge * TRIM_MARGIN_RATIO));
  const x1 = clamp(current.x1 - margin, limitBox.x1, limitBox.x2 - 1);
  const y1 = clamp(current.y1 - margin, limitBox.y1, limitBox.y2 - 1);
  const x2 = clamp(current.x2 + margin, x1 + 1, limitBox.x2);
  const y2 = clamp(current.y2 + margin, y1 + 1, limitBox.y2);
  return { x: area.x + x1, y: area.y + y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * 8 连通的墨迹连通块，返回每块的外接矩形（忽略像素数少于 minPixels 的噪点）。
 * 会修改 ink（访问过的像素标成 2）。
 */
function findComponents(ink: Uint8Array, width: number, height: number, minPixels: number): Box[] {
  const total = width * height;
  let inkCount = 0;
  for (let i = 0; i < total; i++) inkCount += ink[i];
  // 每个像素最多入栈一次
  const stack = new Int32Array(inkCount);
  const boxes: Box[] = [];

  for (let start = 0; start < total; start++) {
    if (ink[start] !== 1) continue;
    ink[start] = 2;
    let top = 0;
    stack[top++] = start;
    let x1 = width;
    let y1 = height;
    let x2 = -1;
    let y2 = -1;
    let count = 0;
    while (top > 0) {
      const p = stack[--top];
      const x = p % width;
      const y = (p - x) / width;
      count++;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      if (y > y2) y2 = y;
      for (let ny = Math.max(0, y - 1), yEnd = Math.min(height - 1, y + 1); ny <= yEnd; ny++) {
        for (let nx = Math.max(0, x - 1), xEnd = Math.min(width - 1, x + 1); nx <= xEnd; nx++) {
          const q = ny * width + nx;
          if (ink[q] === 1) {
            ink[q] = 2;
            stack[top++] = q;
          }
        }
      }
    }
    if (count >= minPixels) boxes.push({ x1, y1, x2: x2 + 1, y2: y2 + 1 });
  }
  return boxes;
}

/**
 * 把同一行上、间隔小的块连起来，返回每个块所在那一行的外接矩形。
 * minHeight：判断间隔时高度至少按这个值算，避免“一”“-”这类很扁的字符把一行断开。
 */
function groupLines(boxes: Box[], minHeight: number): Box[] {
  const n = boxes.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => boxes[a].x1 - boxes[b].x1);
  // 小块高度都小于图形主体的下限，用所有块中的最大高度算出可能的最大间隔，超过就不必再往后比
  let maxHeight = minHeight;
  for (const box of boxes) maxHeight = Math.max(maxHeight, boxHeight(box));
  const maxGap = LINE_GAP_RATIO * maxHeight;

  for (let a = 0; a < n; a++) {
    const i = order[a];
    const bi = boxes[i];
    const hi = boxHeight(bi);
    for (let b = a + 1; b < n; b++) {
      const j = order[b];
      const bj = boxes[j];
      if (bj.x1 - bi.x2 > maxGap) break;
      const hj = boxHeight(bj);
      const gap = Math.max(0, bj.x1 - bi.x2);
      if (gap > LINE_GAP_RATIO * Math.max(hi, hj, minHeight)) continue;
      if (overlapLength(bi.y1, bi.y2, bj.y1, bj.y2) < LINE_OVERLAP_RATIO * Math.min(hi, hj)) continue;
      parent[find(j)] = find(i);
    }
  }

  const groups = new Map<number, Box>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    groups.set(root, unionBox(groups.get(root) ?? null, boxes[i]));
  }
  return boxes.map((box, i) => groups.get(find(i)) ?? box);
}

function boxWidth(b: Box) {
  return b.x2 - b.x1;
}

function boxHeight(b: Box) {
  return b.y2 - b.y1;
}

function boxArea(b: Box) {
  return boxWidth(b) * boxHeight(b);
}

function overlapLength(a1: number, a2: number, b1: number, b2: number) {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
}

function overlapArea(a: Box, b: Box) {
  return overlapLength(a.x1, a.x2, b.x1, b.x2) * overlapLength(a.y1, a.y2, b.y1, b.y2);
}

/** 两个矩形之间的距离（横、竖两个方向的空隙取较大者；相交为 0），斜角上的标注也按这个算 */
function boxDistance(a: Box, b: Box) {
  const dx = Math.max(0, a.x1 - b.x2, b.x1 - a.x2);
  const dy = Math.max(0, a.y1 - b.y2, b.y1 - a.y2);
  return Math.max(dx, dy);
}

function unionBox(a: Box | null, b: Box): Box {
  if (!a) return { ...b };
  return {
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    x2: Math.max(a.x2, b.x2),
    y2: Math.max(a.y2, b.y2),
  };
}

/**
 * 每个像素是否是“墨迹”（1）还是背景（0）。
 * 背景亮度取区域内亮度的 80 百分位；比背景暗 max(40, 背景 × 25%) 以上才算墨迹。
 */
function buildInkMask(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const total = width * height;
  const luma = new Uint8Array(total);
  const histogram = new Uint32Array(256);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    // 几乎透明的像素当作白色背景
    const value =
      data[p + 3] < TRANSPARENT_ALPHA ? 255 : (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114 + 500) / 1000;
    luma[i] = value;
    histogram[luma[i]]++;
  }

  let background = 255;
  const target = total * BACKGROUND_PERCENTILE;
  for (let v = 0, seen = 0; v < 256; v++) {
    seen += histogram[v];
    if (seen >= target) {
      background = v;
      break;
    }
  }
  const threshold = background - Math.max(INK_DELTA_MIN, background * INK_DELTA_RATIO);

  const ink = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (luma[i] < threshold) ink[i] = 1;
  }
  return ink;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("canvas.toBlob returned null"))), "image/png");
  });
}

/** 释放 canvas 占用的内存（iOS Safari 对所有 canvas 的总内存有限制） */
function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
