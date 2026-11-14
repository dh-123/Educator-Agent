"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { cropFigure, type Bbox, type PixelRect } from "@/lib/image/cropFigure";
import type { ImageVersion } from "@/lib/image/compress";

/**
 * 图形裁剪的共享缓存：高清版只解码一次，同一个框只裁剪一次，所有图形组件共用。
 *
 * - 缓存的键由框的坐标和"是否手动框选"组成。用户调整框以后键变了，会重新裁剪。
 * - 按使用计数管理内存：一个裁剪结果没有组件再用时，延迟一会儿再释放（URL.revokeObjectURL）。
 *   延迟是为了切换"编辑 / 完成"、React 严格模式重复执行 effect 时不必重新裁剪。
 * - 换图（Workspace 以压缩版地址作为 key 重新挂载本组件）或卸载时，释放所有 object URL。
 */

export type FigureCropState =
  | { status: "loading" }
  | {
      status: "ready";
      url: string;
      /** 裁剪出的 PNG（复制为富文本、打包下载时用；url 就是它的 object URL） */
      blob: Blob;
      width: number;
      height: number;
      rect: PixelRect;
      /** 图形宽度占原图宽度的比例（0–1），显示时按这个比例缩放，与原图上的大小一致 */
      pageWidthRatio: number;
    }
  | { status: "error" };

const LOADING: FigureCropState = { status: "loading" };
/** 没有组件使用后，裁剪结果保留的时间 */
const RELEASE_DELAY_MS = 30_000;

interface Entry {
  refs: number;
  state: FigureCropState;
  releaseTimer: ReturnType<typeof setTimeout> | null;
  /** 已被释放：之后才完成的裁剪结果直接丢弃 */
  disposed: boolean;
  /** 裁剪完成（成功、失败或被释放）时 resolve，导出时用来等待结果 */
  settled: Promise<void>;
  settle: () => void;
}

function createEntry(): Entry {
  let settle = () => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  return { refs: 0, state: LOADING, releaseTimer: null, disposed: false, settled, settle };
}

/** 缓存的键："1:" 表示手动框选（不加边距），"0:" 表示模型给出的框 */
function cropKey(bbox: Bbox, exact: boolean) {
  return `${exact ? 1 : 0}:${bbox.join(",")}`;
}

function parseKey(key: string): { bbox: Bbox; exact: boolean } {
  const [flag, coords] = key.split(":");
  return { bbox: coords.split(",").map(Number) as Bbox, exact: flag === "1" };
}

class FigureCropStore {
  readonly width: number;
  readonly height: number;
  private readonly blob: Blob;
  private hdUrl: string | null = null;
  private image: Promise<HTMLImageElement> | null = null;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();

  constructor(hd: ImageVersion) {
    this.blob = hd.blob;
    this.width = hd.width;
    this.height = hd.height;
  }

  /** 高清版的 object URL（"调整"弹窗显示原图用），第一次用到时才创建 */
  getHdUrl(): string {
    this.hdUrl ??= URL.createObjectURL(this.blob);
    return this.hdUrl;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState(key: string): FigureCropState | undefined {
    return this.entries.get(key)?.state;
  }

  /** 开始使用某个框的裁剪结果（还没有时开始裁剪） */
  acquire(key: string) {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = createEntry();
      this.entries.set(key, entry);
      void this.run(key, entry);
    }
    if (entry.releaseTimer) {
      clearTimeout(entry.releaseTimer);
      entry.releaseTimer = null;
    }
    entry.refs++;
  }

  /** 不再使用；计数为 0 时延迟释放 */
  release(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs > 0 || entry.releaseTimer) return;
    entry.releaseTimer = setTimeout(() => {
      entry.releaseTimer = null;
      if (entry.refs === 0 && this.entries.get(key) === entry) {
        this.entries.delete(key);
        this.disposeEntry(entry);
      }
    }, RELEASE_DELAY_MS);
  }

  /** 释放所有资源（换图或卸载时）。之后再用到时会重新创建，所以 React 严格模式下也能正常工作 */
  dispose() {
    for (const entry of this.entries.values()) this.disposeEntry(entry);
    this.entries.clear();
    if (this.hdUrl) URL.revokeObjectURL(this.hdUrl);
    this.hdUrl = null;
    this.image = null;
  }

  /**
   * 等待某个框裁剪完成并返回结果（复制为富文本、打包下载用）。
   * 等待期间占用一次计数，结束后释放；已在页面上显示的图形直接用缓存，不会重复裁剪。
   */
  load = async (bbox: Bbox, exact: boolean): Promise<FigureCropState> => {
    const key = cropKey(bbox, exact);
    this.acquire(key);
    const entry = this.entries.get(key);
    try {
      if (!entry) return { status: "error" };
      await entry.settled;
      return entry.state;
    } finally {
      this.release(key);
    }
  };

  private disposeEntry(entry: Entry) {
    entry.disposed = true;
    // 还在等待这个结果的导出不会一直卡住
    entry.settle();
    if (entry.releaseTimer) clearTimeout(entry.releaseTimer);
    entry.releaseTimer = null;
    if (entry.state.status === "ready") URL.revokeObjectURL(entry.state.url);
  }

  /** 解码高清版（所有图形共用一次解码）；失败后允许下次重试 */
  private loadImage(): Promise<HTMLImageElement> {
    if (!this.image) {
      const img = new Image();
      img.decoding = "async";
      img.src = this.getHdUrl();
      const promise = img.decode().then(() => img);
      promise.catch(() => {
        if (this.image === promise) this.image = null;
      });
      this.image = promise;
    }
    return this.image;
  }

  private async run(key: string, entry: Entry) {
    const { bbox, exact } = parseKey(key);
    let next: FigureCropState;
    try {
      const img = await this.loadImage();
      const cropped = await cropFigure(img, this.width, this.height, bbox, { exact });
      if (entry.disposed) return;
      next = {
        status: "ready",
        url: URL.createObjectURL(cropped.blob),
        blob: cropped.blob,
        width: cropped.width,
        height: cropped.height,
        rect: cropped.rect,
        pageWidthRatio: cropped.rect.width / this.width,
      };
    } catch (err) {
      if (entry.disposed) return;
      console.warn("[figure crop]", err);
      next = { status: "error" };
    }
    entry.state = next;
    entry.settle();
    for (const listener of this.listeners) listener();
  }
}

const FigureCropContext = createContext<FigureCropStore | null>(null);

/** 为结果区提供图形裁剪；hd 是阶段 3 生成的高清版 */
export function FigureCropProvider({ hd, children }: { hd: ImageVersion; children: ReactNode }) {
  // hd 变化时由调用方用 key 重新挂载，所以这里只在首次渲染时创建
  const [store] = useState(() => new FigureCropStore(hd));
  useEffect(() => () => store.dispose(), [store]);
  return <FigureCropContext.Provider value={store}>{children}</FigureCropContext.Provider>;
}

/** 高清原图的地址和尺寸（"调整 / 添加图形"弹窗用） */
export function useHdImage(): { url: string; width: number; height: number } | null {
  const store = useContext(FigureCropContext);
  if (!store) return null;
  return { url: store.getHdUrl(), width: store.width, height: store.height };
}

/**
 * 导出用：返回"等待某个框裁剪完成"的函数，结果和页面显示共用同一份缓存。
 * 不在 FigureCropProvider 里面时返回 null。
 */
export function useFigureLoader(): ((bbox: Bbox, exact: boolean) => Promise<FigureCropState>) | null {
  return useContext(FigureCropContext)?.load ?? null;
}

/**
 * 某个框的裁剪结果。bbox 为 null 时返回 null（没有可裁剪的位置）。
 * exact 为 true 表示手动框选的框：不加边距、不自动收紧。
 */
export function useCroppedFigure(bbox: Bbox | null | undefined, exact: boolean): FigureCropState | null {
  const store = useContext(FigureCropContext);
  const key = bbox ? cropKey(bbox, exact) : null;

  const subscribe = useCallback((listener: () => void) => (store ? store.subscribe(listener) : () => {}), [store]);
  const state = useSyncExternalStore(
    subscribe,
    () => (store && key ? store.getState(key) : undefined),
    () => undefined,
  );

  useEffect(() => {
    if (!store || !key) return;
    store.acquire(key);
    return () => store.release(key);
  }, [store, key]);

  if (!key) return null;
  return state ?? LOADING;
}
