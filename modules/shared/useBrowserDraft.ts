"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

const memory = new Map<string, string>();
const eventName = "science-studio-draft-change";
function subscribe(listener: () => void) {
  window.addEventListener(eventName, listener); window.addEventListener("storage", listener);
  return () => { window.removeEventListener(eventName, listener); window.removeEventListener("storage", listener); };
}
function read(key: string) {
  try { return window.localStorage.getItem(key) ?? memory.get(key) ?? null; }
  catch { return memory.get(key) ?? null; }
}
export function useBrowserDraft<T>(key: string, fallback: T): [T, (update: T | ((previous: T) => T)) => void] {
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null);
  const fallbackJson = JSON.stringify(fallback);
  const value = useMemo(() => {
    try { return JSON.parse(raw ?? fallbackJson) as T; } catch { return JSON.parse(fallbackJson) as T; }
  }, [raw, fallbackJson]);
  const setValue = useCallback((update: T | ((previous: T) => T)) => {
    let previous: T;
    try { previous = JSON.parse(read(key) ?? fallbackJson); } catch { previous = JSON.parse(fallbackJson); }
    const next = typeof update === "function" ? (update as (previous: T) => T)(previous) : update;
    const json = JSON.stringify(next); memory.set(key, json);
    try { window.localStorage.setItem(key, json); } catch { /* Private mode: keep the current session usable. */ }
    window.dispatchEvent(new Event(eventName));
  }, [key, fallbackJson]);
  return [value, setValue];
}
