import imageCompression from "browser-image-compression";
import { isHeic } from "@/lib/image/validate";

/**
 * 图片预处理：HEIC 转换、EXIF 方向、旋转、裁剪、高清版与压缩版双版本生成。
 * 全部在浏览器内存中完成，不上传、不写文件。
 *
 * 坐标约定：
 * - 先把原图按 EXIF 摆正（浏览器的 <img> 和 drawImage 会自动按 EXIF 方向显示），
 *   再按 90° 的倍数顺时针旋转，裁剪框是相对于"旋转后的图片"的百分比（0–100）
 * - 压缩版直接由高清版等比缩小得到，两者的裁剪范围和方向完全一致，
 *   因此后续 OCR 返回的 0–1000 归一化坐标可以直接换算到高清版上
 */

/** 处理失败的错误码，界面按当前语言显示提示（见 messages 中的 Processing.errors） */
export type ImageProcessingErrorCode = "HEIC_CONVERT_FAILED" | "DECODE_FAILED" | "PROCESS_FAILED";

export class ImageProcessingError extends Error {
  constructor(
    public readonly code: ImageProcessingErrorCode,
    cause?: unknown,
  ) {
    super(code, { cause });
    this.name = "ImageProcessingError";
  }
}

/** 顺时针旋转角度 */
export type Rotation = 0 | 90 | 180 | 270;

/** 相对于旋转后图片的裁剪框，单位为百分比（0–100） */
export interface PercentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 整张图片 */
export const FULL_RECT: PercentRect = { x: 0, y: 0, width: 100, height: 100 };

/** 已解码、可直接绘制的原图（已按 EXIF 摆正） */
export interface SourceImage {
  img: HTMLImageElement;
  /** img 使用的 object URL，替换图片或卸载时由调用方调用 releaseSourceImage 释放 */
  url: string;
  /** 摆正后的宽高 */
  width: number;
  height: number;
}

/** 一个输出版本 */
export interface ImageVersion {
  blob: Blob;
  width: number;
  height: number;
}

export interface ProcessedImage {
  /** 高清版：旋转、裁剪后不缩放（只有超过浏览器 canvas 上限时才等比缩小） */
  hd: ImageVersion;
  /** 高清版是否因为超过 canvas 上限被缩小过 */
  hdDownscaled: boolean;
  /** 压缩版：长边 ≤ 2000px，JPEG，目标体积 < 1.5MB，用于发送给 OCR */
  compressed: ImageVersion;
}

/** 高清版 JPEG 质量：肉眼看不出损失，生成速度和内存占用都比 PNG 小得多 */
const HD_JPEG_QUALITY = 0.95;
/** 压缩版：长边上限、JPEG 质量、目标体积 */
const COMPRESSED_MAX_SIDE = 2000;
const COMPRESSED_JPEG_QUALITY = 0.85;
const COMPRESSED_MAX_MB = 1.5;
/**
 * iOS Safari 单个 canvas 最多约 16,777,216 像素（4096×4096），超过后绘制失败或得到空白图。
 * 留一点余量取 1600 万；iPhone 4800 万像素的照片按比例缩到约 4600×3500，裁剪图形仍足够清晰
 */
const MAX_CANVAS_PIXELS = 16_000_000;
/** 部分浏览器对 canvas 单边长度也有上限 */
const MAX_CANVAS_SIDE = 16_384;
/** 裁剪界面预览图的长边上限：只用于显示，太大反而拖慢手机 */
const PREVIEW_MAX_SIDE = 1600;

/** 用 <img> 解码 Blob；现代浏览器会自动按 EXIF 方向摆正，naturalWidth/Height 也是摆正后的尺寸 */
async function decodeWithImg(blob: Blob): Promise<SourceImage> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty image");
    return { img, url, width: img.naturalWidth, height: img.naturalHeight };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/** HEIC → JPEG。heic2any 体积大且加载时就会访问 window，所以用到时才动态加载 */
async function convertHeicToJpeg(file: Blob): Promise<Blob> {
  const { default: heic2any } = await import("heic2any");
  const result = await heic2any({ blob: file, toType: "image/jpeg", quality: HD_JPEG_QUALITY });
  // 多帧 HEIC（如连拍）会返回数组，只取第一张
  const blob = Array.isArray(result) ? result[0] : result;
  if (!blob) throw new Error("heic2any returned no image");
  return blob;
}

/**
 * 读取用户选择的图片。
 * - 先让浏览器自己解码（Safari 能直接解码 HEIC，速度快，也能处理新款 iPhone 的照片）
 * - 浏览器解码失败且是 HEIC 时，再用 heic2any 转成 JPEG
 */
export async function loadSourceImage(file: File): Promise<SourceImage> {
  try {
    return await decodeWithImg(file);
  } catch (err) {
    if (!isHeic(file)) throw new ImageProcessingError("DECODE_FAILED", err);
  }

  let jpeg: Blob;
  try {
    jpeg = await convertHeicToJpeg(file);
  } catch (err) {
    throw new ImageProcessingError("HEIC_CONVERT_FAILED", err);
  }
  try {
    return await decodeWithImg(jpeg);
  } catch (err) {
    throw new ImageProcessingError("DECODE_FAILED", err);
  }
}

/** 释放原图占用的 object URL */
export function releaseSourceImage(source: SourceImage | null | undefined) {
  if (source) URL.revokeObjectURL(source.url);
}

/** 旋转后的宽高（转 90° / 270° 时宽高互换） */
export function rotatedSize(source: SourceImage, rotation: Rotation) {
  return rotation % 180 === 0
    ? { width: source.width, height: source.height }
    : { width: source.height, height: source.width };
}

/** 把裁剪框随图片一起旋转 90°，这样用户旋转图片后，原来框选的区域保持不变 */
export function rotateRect(rect: PercentRect, direction: "left" | "right"): PercentRect {
  return direction === "right"
    ? // 顺时针：原来的左上角转到右上角
      { x: 100 - (rect.y + rect.height), y: rect.x, width: rect.height, height: rect.width }
    : // 逆时针：原来的左上角转到左下角
      { x: rect.y, y: 100 - (rect.x + rect.width), width: rect.height, height: rect.width };
}

/** 角度加减 90° */
export function addRotation(rotation: Rotation, direction: "left" | "right"): Rotation {
  return (((rotation + (direction === "right" ? 90 : 270)) % 360) as Rotation);
}

/** 百分比裁剪框 → 旋转后图片上的整数像素矩形（限制在图片范围内，至少 1px） */
function toPixelRect(rect: PercentRect, width: number, height: number) {
  const x = Math.min(Math.max(Math.round((rect.x / 100) * width), 0), width - 1);
  const y = Math.min(Math.max(Math.round((rect.y / 100) * height), 0), height - 1);
  const w = Math.min(Math.max(Math.round((rect.width / 100) * width), 1), width - x);
  const h = Math.min(Math.max(Math.round((rect.height / 100) * height), 1), height - y);
  return { x, y, width: w, height: h };
}

/** 在不超过 canvas 像素和单边上限的前提下，计算缩放比例（≤ 1） */
function fitCanvasScale(width: number, height: number, maxSide = Infinity) {
  return Math.min(
    1,
    Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
    MAX_CANVAS_SIDE / Math.max(width, height),
    maxSide / Math.max(width, height),
  );
}

/**
 * 核心绘制：在一次 drawImage 中完成"旋转 + 裁剪 + 缩放"。
 * canvas 只按输出尺寸创建，从不创建整张原图大小的 canvas，避免大照片超出 iOS 的 canvas 上限。
 */
function drawRotatedCrop(
  source: SourceImage,
  rotation: Rotation,
  rect: PercentRect,
  maxSide = Infinity,
): HTMLCanvasElement {
  const rotated = rotatedSize(source, rotation);
  const crop = toPixelRect(rect, rotated.width, rotated.height);
  const scale = fitCanvasScale(crop.width, crop.height, maxSide);

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(crop.width * scale));
  canvas.height = Math.max(1, Math.round(crop.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageProcessingError("PROCESS_FAILED");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // 坐标变换从后往前看：原图坐标 → 旋转到"旋转后图片"的坐标 → 平移到裁剪框左上角 → 缩放到输出尺寸
  ctx.scale(canvas.width / crop.width, canvas.height / crop.height);
  ctx.translate(-crop.x, -crop.y);
  switch (rotation) {
    case 90: // (x, y) → (H - y, x)
      ctx.translate(source.height, 0);
      ctx.rotate(Math.PI / 2);
      break;
    case 180: // (x, y) → (W - x, H - y)
      ctx.translate(source.width, source.height);
      ctx.rotate(Math.PI);
      break;
    case 270: // (x, y) → (y, W - x)
      ctx.translate(0, source.width);
      ctx.rotate(-Math.PI / 2);
      break;
  }
  ctx.drawImage(source.img, 0, 0, source.width, source.height);
  return canvas;
}

/** canvas → JPEG Blob */
function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageProcessingError("PROCESS_FAILED"))),
      "image/jpeg",
      quality,
    );
  });
}

/** 释放 canvas 占用的内存（iOS Safari 对所有 canvas 的总内存也有限制） */
function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** 生成裁剪界面用的预览图（已旋转、缩小），返回 object URL，由调用方释放 */
export async function renderPreview(
  source: SourceImage,
  rotation: Rotation,
): Promise<{ url: string; width: number; height: number }> {
  const canvas = drawRotatedCrop(source, rotation, FULL_RECT, PREVIEW_MAX_SIDE);
  try {
    // 预览只用于显示，质量不需要太高
    const blob = await canvasToJpeg(canvas, 0.9);
    return { url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * 生成高清版和压缩版。
 * 压缩版由高清版的 canvas 直接等比缩小得到，保证两者的裁剪范围和方向完全一致。
 */
export async function processImage(
  source: SourceImage,
  rotation: Rotation,
  rect: PercentRect,
): Promise<ProcessedImage> {
  let hdCanvas: HTMLCanvasElement | null = null;
  let smallCanvas: HTMLCanvasElement | null = null;
  try {
    const rotated = rotatedSize(source, rotation);
    const crop = toPixelRect(rect, rotated.width, rotated.height);

    // 1. 高清版：旋转 + 裁剪，不缩放（超过 canvas 上限时等比缩小）
    hdCanvas = drawRotatedCrop(source, rotation, rect);
    const hdBlob = await canvasToJpeg(hdCanvas, HD_JPEG_QUALITY);
    const hd: ImageVersion = { blob: hdBlob, width: hdCanvas.width, height: hdCanvas.height };
    const hdDownscaled = hd.width < crop.width || hd.height < crop.height;

    // 2. 压缩版：从高清版缩小到长边 ≤ 2000px，JPEG 质量 0.85
    const scale = Math.min(1, COMPRESSED_MAX_SIDE / Math.max(hd.width, hd.height));
    smallCanvas = document.createElement("canvas");
    smallCanvas.width = Math.max(1, Math.round(hd.width * scale));
    smallCanvas.height = Math.max(1, Math.round(hd.height * scale));
    const ctx = smallCanvas.getContext("2d");
    if (!ctx) throw new ImageProcessingError("PROCESS_FAILED");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(hdCanvas, 0, 0, smallCanvas.width, smallCanvas.height);
    // 高清版已经编码成 Blob，尽早释放它的 canvas
    releaseCanvas(hdCanvas);
    hdCanvas = null;

    let compressedBlob = await canvasToJpeg(smallCanvas, COMPRESSED_JPEG_QUALITY);
    let compressedWidth = smallCanvas.width;
    let compressedHeight = smallCanvas.height;

    // 3. 仍超过 1.5MB（内容非常密集时才会发生）：交给 browser-image-compression 继续压缩。
    //    它会逐步降低质量，必要时等比缩小分辨率，宽高比不变，归一化坐标仍然对得上
    if (compressedBlob.size > COMPRESSED_MAX_MB * 1024 * 1024) {
      const input = new File([compressedBlob], "compressed.jpg", { type: "image/jpeg" });
      compressedBlob = await imageCompression(input, {
        maxSizeMB: COMPRESSED_MAX_MB,
        maxWidthOrHeight: COMPRESSED_MAX_SIDE,
        initialQuality: COMPRESSED_JPEG_QUALITY,
        fileType: "image/jpeg",
        // 不用 Web Worker：它默认要从 CDN 下载脚本，会多一次外部请求
        useWebWorker: false,
      });
      const size = await readImageSize(compressedBlob);
      compressedWidth = size.width;
      compressedHeight = size.height;
    }

    return {
      hd,
      hdDownscaled,
      compressed: { blob: compressedBlob, width: compressedWidth, height: compressedHeight },
    };
  } catch (err) {
    if (err instanceof ImageProcessingError) throw err;
    throw new ImageProcessingError("PROCESS_FAILED", err);
  } finally {
    if (hdCanvas) releaseCanvas(hdCanvas);
    if (smallCanvas) releaseCanvas(smallCanvas);
  }
}

/** 读取 Blob 图片的宽高 */
async function readImageSize(blob: Blob) {
  const decoded = await decodeWithImg(blob);
  URL.revokeObjectURL(decoded.url);
  return { width: decoded.width, height: decoded.height };
}
