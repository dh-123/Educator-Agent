"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** 摄像头错误类型，界面按当前语言显示对应提示（见 messages 中的 Camera.errors） */
export type CameraError = "NOT_ALLOWED" | "NOT_FOUND" | "INSECURE" | "IN_USE" | "UNKNOWN";

type Facing = "environment" | "user";
type Status = "starting" | "live" | "error";

interface CameraCaptureProps {
  /** 拍照成功后回调，传回 JPEG 文件（与上传的图片走同一套校验和预览流程） */
  onCapture: (file: File) => void;
  /** 用户点击"取消"关闭摄像头 */
  onCancel: () => void;
  /** 改用系统相机（兜底方案）；必须在点击事件中同步调用，浏览器才允许打开文件选择框 */
  onUseSystemCamera: () => void;
}

/** 截图保存为 JPEG 的质量 */
const JPEG_QUALITY = 0.92;

/** 非 HTTPS（且不是 localhost）时浏览器不提供 getUserMedia，用这个错误区分 */
class InsecureContextError extends Error {
  constructor() {
    super("getUserMedia is only available in secure contexts (HTTPS or localhost)");
    this.name = "InsecureContextError";
  }
}

/**
 * 打开摄像头。
 * - facingMode 用 ideal：手机上优先前/后置；电脑摄像头不区分朝向时也不会报错
 * - 分辨率用 ideal 请求尽量高（4096×2160），摄像头达不到时浏览器会自动降到它支持的最高分辨率
 */
async function openCamera(facing: Facing): Promise<MediaStream> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new InsecureContextError();
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: facing },
      width: { ideal: 4096 },
      height: { ideal: 2160 },
    },
  });
}

/** 把浏览器抛出的错误归类为界面上的几种提示 */
function toCameraError(err: unknown): CameraError {
  if (err instanceof InsecureContextError) return "INSECURE";
  const name = err instanceof Error ? err.name : "";
  switch (name) {
    // 用户拒绝，或浏览器/系统策略禁止使用摄像头
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "NOT_ALLOWED";
    // 没有摄像头（或没有满足条件的摄像头）
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "NOT_FOUND";
    // 摄像头被其他程序占用，或硬件无法启动
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "IN_USE";
    default:
      return "UNKNOWN";
  }
}

/** 停止视频流的所有轨道，释放摄像头（指示灯熄灭） */
function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * 网页内摄像头拍照：
 * - 手机默认后置摄像头，有两个以上摄像头时显示"切换摄像头"按钮
 * - 实时预览，点击"拍照"用 canvas 按视频实际像素截取当前帧，输出 JPEG
 * - 前置摄像头的预览做镜像（像照镜子），保存的照片不镜像，避免题目文字左右颠倒
 * - 拍照完成、取消、组件卸载、切换到其他标签页时都会停止所有轨道，释放摄像头；
 *   回到本页时自动重新打开
 */
export default function CameraCapture({
  onCapture,
  onCancel,
  onUseSystemCamera,
}: CameraCaptureProps) {
  const t = useTranslations("Camera");

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facing, setFacing] = useState<Facing>("environment");
  const [status, setStatus] = useState<Status>("starting");
  const [error, setError] = useState<CameraError | null>(null);
  const [mirrored, setMirrored] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  // 页面切到后台时为 true，此时摄像头保持关闭
  const [pageHidden, setPageHidden] = useState(false);
  // 点击"重试"时加 1，触发重新打开摄像头
  const [attempt, setAttempt] = useState(0);

  // 打开摄像头；切换前后摄像头、重试、页面回到前台时重新执行
  useEffect(() => {
    if (pageHidden) return;

    const video = videoRef.current;
    // 异步打开期间组件可能已卸载或参数已变化，用这个标记丢弃过期的结果
    let cancelled = false;

    openCamera(facing)
      .then((stream) => {
        if (cancelled) {
          stopStream(stream);
          return;
        }
        streamRef.current = stream;

        const track = stream.getVideoTracks()[0];
        // 后置摄像头不镜像；前置或朝向未知（电脑摄像头通常对着用户）时镜像预览
        setMirrored(track?.getSettings().facingMode !== "environment");
        // 摄像头被系统或其他程序中途收回时提示用户（我们自己调用 stop() 不会触发 ended）
        if (track) {
          track.onended = () => {
            if (cancelled) return;
            setError("IN_USE");
            setStatus("error");
          };
        }

        if (video) {
          video.srcObject = stream;
          // 已设置 autoPlay，这里再主动播放一次，兼容个别浏览器；失败时不影响后续流程
          video.play().catch(() => {});
        }

        // 授权后才能拿到完整的设备列表，用来决定是否显示"切换摄像头"按钮
        navigator.mediaDevices
          .enumerateDevices()
          .then((devices) => {
            if (cancelled) return;
            setCanSwitch(devices.filter((d) => d.kind === "videoinput").length >= 2);
          })
          .catch(() => {});
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(toCameraError(err));
        setStatus("error");
      });

    return () => {
      cancelled = true;
      stopStream(streamRef.current);
      streamRef.current = null;
      if (video) video.srcObject = null;
    };
  }, [facing, attempt, pageHidden]);

  // 切换到其他标签页或锁屏时关闭摄像头，回来时自动重新打开
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        setPageHidden(true);
      } else {
        setStatus("starting");
        setPageHidden(false);
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  function handleSwitch() {
    // 先进入"正在打开"状态；effect 的清理函数会先关闭旧摄像头再打开新的（手机通常不能同时打开两个）
    setStatus("starting");
    setFacing((prev) => (prev === "environment" ? "user" : "environment"));
  }

  function handleRetry() {
    setError(null);
    setStatus("starting");
    setAttempt((n) => n + 1);
  }

  function failCapture() {
    setIsCapturing(false);
    setError("UNKNOWN");
    setStatus("error");
  }

  async function handleCapture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || isCapturing) return;
    setIsCapturing(true);

    // 按视频的实际像素截图（不是页面上显示的尺寸），保留最高画质
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      failCapture();
      return;
    }
    // 直接绘制原始画面，不做镜像，保证照片里的文字方向正确
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    // 释放 canvas 占用的内存（iOS Safari 对 canvas 总内存有限制）
    canvas.width = 0;
    canvas.height = 0;

    if (!blob) {
      failCapture();
      return;
    }

    // 拍完立即释放摄像头
    stopStream(streamRef.current);
    streamRef.current = null;

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = new File([blob], `camera-${timestamp}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
    onCapture(file);
  }

  const isLive = status === "live";

  return (
    <section className="flex flex-col gap-3" aria-label={t("title")}>
      <h2 className="text-base font-medium">{t("title")}</h2>

      <div className="relative flex min-h-64 items-center justify-center overflow-hidden rounded-lg bg-black">
        {/* playsInline + muted + autoPlay：iOS Safari 才会在页面内播放，而不是全屏 */}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-label={t("previewLabel")}
          onLoadedMetadata={() => {
            if (streamRef.current) setStatus("live");
          }}
          className={`block max-h-[70vh] w-full object-contain ${mirrored ? "-scale-x-100" : ""} ${
            isLive ? "" : "invisible"
          }`}
        />

        {status === "starting" && (
          <p
            role="status"
            className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80"
          >
            {t("starting")}
          </p>
        )}

        {status === "error" && error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-muted p-6 text-center">
            <p role="alert" className="text-sm text-destructive">
              {t(`errors.${error}` as const)}
            </p>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              {error !== "INSECURE" && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="h-12 sm:h-10"
                  aria-label={t("retryLabel")}
                  onClick={handleRetry}
                >
                  {t("retry")}
                </Button>
              )}
              <Button
                type="button"
                size="lg"
                className="h-12 sm:h-10"
                aria-label={t("useSystemCameraLabel")}
                onClick={onUseSystemCamera}
              >
                {t("useSystemCamera")}
              </Button>
            </div>
          </div>
        )}
      </div>

      {isLive && <p className="text-xs text-muted-foreground">{t("qualityHint")}</p>}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          size="lg"
          className="h-14 text-base sm:h-10 sm:text-sm"
          aria-label={t("captureLabel")}
          disabled={!isLive || isCapturing}
          onClick={handleCapture}
        >
          {t("capture")}
        </Button>
        {canSwitch && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 sm:h-10"
            aria-label={t("switchLabel")}
            disabled={status === "starting" || isCapturing}
            onClick={handleSwitch}
          >
            {t("switch")}
          </Button>
        )}
        {isLive && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 sm:h-10"
            aria-label={t("useSystemCameraLabel")}
            onClick={onUseSystemCamera}
          >
            {t("useSystemCamera")}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="h-12 sm:h-10"
          aria-label={t("cancelLabel")}
          onClick={onCancel}
        >
          {t("cancel")}
        </Button>
      </div>
    </section>
  );
}
