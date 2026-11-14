"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import ReactCrop, { type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { RotateCcw, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  FULL_RECT,
  addRotation,
  renderPreview,
  rotateRect,
  type PercentRect,
  type Rotation,
  type SourceImage,
} from "@/lib/image/compress";

interface ImageCropperProps {
  source: SourceImage;
  /** 初始旋转角度和裁剪框（"重新裁剪"时恢复上一次的选择） */
  initialRotation: Rotation;
  initialRect: PercentRect;
  /** 正在生成高清版和压缩版，此时禁用所有操作 */
  busy: boolean;
  /** 用户点击"确认"，返回旋转角度和相对于旋转后图片的百分比裁剪框 */
  onConfirm: (rotation: Rotation, rect: PercentRect) => void;
  /** 放弃这张图，重新选择 */
  onReplace: () => void;
}

/** 生成好的预览图，记下它对应的旋转角度，避免旋转后短暂显示旧角度的图片 */
interface Preview {
  url: string;
  rotation: Rotation;
}

/** 选框最小尺寸（屏幕像素），避免误触后选框缩成一个点 */
const MIN_CROP_PX = 24;

function toPercentCrop(rect: PercentRect): PercentCrop {
  return { unit: "%", ...rect };
}

/**
 * 题目区域裁剪与旋转：
 * - 自由比例矩形选框，默认选中整张图片，坐标用百分比，与屏幕上显示的大小无关
 * - "向左转 / 向右转"每次旋转 90°，选框跟着图片一起旋转，框住的内容不变
 * - 旋转只更新预览（缩小后的图片），点击"确认"时才按原图分辨率生成高清版和压缩版
 */
export default function ImageCropper({
  source,
  initialRotation,
  initialRect,
  busy,
  onConfirm,
  onReplace,
}: ImageCropperProps) {
  const t = useTranslations("Cropper");

  const [rotation, setRotation] = useState<Rotation>(initialRotation);
  const [crop, setCrop] = useState<PercentCrop>(() => toPercentCrop(initialRect));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  // 旋转角度变化时重新生成预览图，并释放旧的 object URL
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    renderPreview(source, rotation)
      .then(({ url }) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setPreview({ url, rotation });
        setPreviewFailed(false);
      })
      .catch(() => {
        if (!cancelled) setPreviewFailed(true);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [source, rotation]);

  function rotate(direction: "left" | "right") {
    setRotation((r) => addRotation(r, direction));
    setCrop((c) => toPercentCrop(rotateRect(c, direction)));
  }

  function reset() {
    setRotation(0);
    setCrop(toPercentCrop(FULL_RECT));
  }

  function confirm() {
    const { x, y, width, height } = crop;
    onConfirm(rotation, { x, y, width, height });
  }

  // 预览图与当前角度一致时才显示，否则显示"正在准备预览"
  const previewReady = preview !== null && preview.rotation === rotation;
  const hasSelection = crop.width > 0 && crop.height > 0;
  const disabled = busy || !previewReady;

  return (
    <section className="flex flex-col gap-3" aria-label={t("title")}>
      <h2 className="text-base font-medium">{t("title")}</h2>

      {/* 规格要求的框选提示 */}
      <p className="rounded-md bg-primary/5 px-3 py-2 text-sm font-medium text-foreground">
        {t("tip")}
      </p>
      <p className="text-xs text-muted-foreground">{t("instructions")}</p>

      <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-lg border bg-muted/30 p-2">
        {previewFailed ? (
          <p role="alert" className="p-6 text-center text-sm text-destructive">
            {t("previewFailed")}
          </p>
        ) : previewReady ? (
          <ReactCrop
            crop={crop}
            onChange={(_, percentCrop) => setCrop(percentCrop)}
            keepSelection
            minWidth={MIN_CROP_PX}
            minHeight={MIN_CROP_PX}
            disabled={busy}
            ariaLabels={{
              cropArea: t("aria.cropArea"),
              nwDragHandle: t("aria.nwDragHandle"),
              nDragHandle: t("aria.nDragHandle"),
              neDragHandle: t("aria.neDragHandle"),
              eDragHandle: t("aria.eDragHandle"),
              seDragHandle: t("aria.seDragHandle"),
              sDragHandle: t("aria.sDragHandle"),
              swDragHandle: t("aria.swDragHandle"),
              wDragHandle: t("aria.wDragHandle"),
            }}
          >
            {/* 预览是浏览器内存中的 blob 地址，next/image 的优化对它不适用，所以使用原生 img */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview.url}
              alt={t("previewAlt")}
              className="block h-auto max-h-[65vh] w-auto max-w-full"
            />
          </ReactCrop>
        ) : (
          <p role="status" className="p-6 text-center text-sm text-muted-foreground">
            {t("preparing")}
          </p>
        )}
      </div>

      {/* 旋转与重置 */}
      <div className="grid grid-cols-3 gap-3 sm:flex">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-12 sm:h-10"
          aria-label={t("rotateLeftLabel")}
          disabled={disabled}
          onClick={() => rotate("left")}
        >
          <RotateCcw aria-hidden="true" />
          {t("rotateLeft")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-12 sm:h-10"
          aria-label={t("rotateRightLabel")}
          disabled={disabled}
          onClick={() => rotate("right")}
        >
          <RotateCw aria-hidden="true" />
          {t("rotateRight")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="h-12 sm:h-10"
          aria-label={t("resetLabel")}
          disabled={disabled}
          onClick={reset}
        >
          {t("reset")}
        </Button>
      </div>

      {/* 确认 / 换一张图 */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          size="lg"
          className="h-14 text-base sm:h-10 sm:text-sm"
          aria-label={t("confirmLabel")}
          disabled={disabled || !hasSelection}
          onClick={confirm}
        >
          {busy ? t("processing") : t("confirm")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-12 sm:h-10"
          aria-label={t("replaceLabel")}
          disabled={busy}
          onClick={onReplace}
        >
          {t("replace")}
        </Button>
      </div>
    </section>
  );
}
