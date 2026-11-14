"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import CameraCapture from "@/components/CameraCapture";
import {
  IMAGE_ACCEPT_ATTR,
  validateImageFile,
  type ImageValidationError,
} from "@/lib/image/validate";

interface ImageUploaderProps {
  /** 校验通过的图片文件，交给上层（Workspace）进入裁剪流程 */
  onFile: (file: File) => void;
}

/**
 * 获取图片（只负责拿到并校验文件，预览和裁剪由 Workspace / ImageCropper 负责）：
 * - 点击"选择图片"从设备中选择
 * - 拖拽图片到虚线框内
 * - 在页面任意位置按 Ctrl+V / ⌘V 粘贴截图
 * - "网页拍照"在页面内打开摄像头（CameraCapture）
 * - "系统相机"是兜底方案：手机上直接打开系统相机（capture="environment"，使用后置摄像头），
 *   画质和对焦通常比网页内拍照更好；电脑上会退化为普通的文件选择
 */
export default function ImageUploader({ onFile }: ImageUploaderProps) {
  const t = useTranslations("Uploader");

  const [error, setError] = useState<ImageValidationError | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // 是否正在显示网页摄像头
  const [cameraOpen, setCameraOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  /** 校验文件，通过后交给上层 */
  function acceptFile(file: File | undefined | null) {
    if (!file) return;

    const validationError = validateImageFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    // 拿到图片后关闭网页摄像头（例如摄像头打开时用户粘贴了截图）
    setCameraOpen(false);
    onFile(file);
  }

  /** 网页摄像头拍照完成：与上传的图片走同一套校验流程 */
  function handleCameraCapture(file: File) {
    setCameraOpen(false);
    acceptFile(file);
  }

  /** 从网页摄像头改用系统相机：在点击事件中同步触发文件选择框，浏览器才会放行 */
  function openSystemCamera() {
    setCameraOpen(false);
    cameraInputRef.current?.click();
  }

  function openWebCamera() {
    setError(null);
    setCameraOpen(true);
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    acceptFile(event.target.files?.[0]);
    // 清空 input，这样再次选择同一个文件也能触发 change 事件
    event.target.value = "";
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    // 拖到子元素上也会触发 dragleave，只有真正离开拖放区域时才取消高亮
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    acceptFile(event.dataTransfer.files?.[0]);
  }

  // 全局监听粘贴事件（Ctrl+V / ⌘V 粘贴截图）
  // 用 ref 保存最新的处理函数，事件监听只注册一次
  const acceptFileRef = useRef(acceptFile);
  useEffect(() => {
    acceptFileRef.current = acceptFile;
  });

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      // 在输入框里粘贴文字时不拦截（为后续的编辑模式预留）
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;

      const file = event.clipboardData?.files?.[0];
      if (!file) return;
      event.preventDefault();
      acceptFileRef.current(file);
    }

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  // 隐藏的文件选择框：普通选择 + 系统相机
  const hiddenInputs = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT_ATTR}
        className="hidden"
        onChange={handleInputChange}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleInputChange}
        tabIndex={-1}
        aria-hidden="true"
      />
    </>
  );

  const errorMessage = error ? (
    <p role="alert" className="text-sm text-destructive">
      {t(`errors.${error}` as const)}
    </p>
  ) : null;

  // 网页摄像头：显示在上传框的位置，拍完照直接进入裁剪
  if (cameraOpen) {
    return (
      <>
        {hiddenInputs}
        <CameraCapture
          onCapture={handleCameraCapture}
          onCancel={() => setCameraOpen(false)}
          onUseSystemCamera={openSystemCamera}
        />
        {errorMessage}
      </>
    );
  }

  // 未选择图片：显示拖放区域和按钮
  return (
    <section className="flex flex-col gap-3" aria-label={t("title")}>
      {hiddenInputs}
      <h2 className="text-base font-medium">{t("title")}</h2>
      <div
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex flex-col items-center gap-4 rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors ${
          isDragging ? "border-primary bg-primary/5" : "border-muted-foreground/30"
        }`}
      >
        <p className="text-sm text-muted-foreground">
          {isDragging ? t("dropActive") : t("dropHint")}
        </p>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Button
            type="button"
            size="lg"
            className="h-12 sm:h-10"
            aria-label={t("chooseFileLabel")}
            onClick={() => fileInputRef.current?.click()}
          >
            {t("chooseFile")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 sm:h-10"
            aria-label={t("webCameraLabel")}
            onClick={openWebCamera}
          >
            {t("webCamera")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 sm:h-10"
            aria-label={t("systemCameraLabel")}
            onClick={() => cameraInputRef.current?.click()}
          >
            {t("systemCamera")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("formats")}</p>
      </div>
      {errorMessage}
    </section>
  );
}
