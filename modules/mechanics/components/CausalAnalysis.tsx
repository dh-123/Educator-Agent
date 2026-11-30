"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CausalStep } from "../domain/types";
import type { DerivationResult } from "../domain/derivation";

const cache = new Map<string, DerivationResult>();
export function PredictionAnalysis({ model, parameters, prediction }: {
  model: string; parameters: Record<string, number>; prediction: number;
}) {
  const payload = JSON.stringify({ model, parameters, focus: "prediction", prediction });
  return <Analysis key={payload} payload={payload} standard={[]} focused />;
}
export default function CausalAnalysis({ model, parameters, standard, prediction }: {
  model: string; parameters: Record<string, number>; standard: CausalStep[]; prediction?: number;
}) {
  const payload = JSON.stringify({ model, parameters });
  const [previous, setPrevious] = useState<{ payload: string; result: DerivationResult } | null>(null);
  const remember = useCallback((payload: string, result: DerivationResult) => setPrevious({ payload, result }), []);
  const stale = previous && previous.payload !== payload && JSON.parse(previous.payload).model === model ? previous : null;
  // Keying the inner component invalidates stale results immediately when parameters change.
  const focused = JSON.stringify({ model, parameters, focus: "prediction", prediction });
  return <><Analysis key={payload} payload={payload} standard={standard} onResult={remember} stale={!!stale} />
    {stale && <details className="mmlab-stale-analysis"><summary>旧 AI 解析 · 基于调整前条件，仅供对照</summary><p>当前条件已变化，请使用上方按钮重新生成。旧条件：{Object.entries(JSON.parse(stale.payload).parameters).map(([key, value]) => `${key}=${value}`).join("，")}。</p><p>{stale.result.overview}</p><ol>{stale.result.steps.map(s => <li key={s.step}><strong>{s.law}</strong>：{s.explanation}<br/><code>{s.formula}</code></li>)}</ol><p>易错点：{stale.result.pitfall}</p></details>}
    {prediction !== undefined && <details className="mmlab-derive"><summary>针对本次预测的解释</summary><Analysis key={focused} payload={focused} standard={standard} focused /></details>}</>;
}

function Analysis({ payload, standard, focused = false, stale = false, onResult }: { payload: string; standard: CausalStep[]; focused?: boolean; stale?: boolean; onResult?: (payload: string, result: DerivationResult) => void }) {
  const [result, setResult] = useState<DerivationResult | null>(() => cache.get(payload) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { if (result) onResult?.(payload, result); }, [result, payload, onResult]);
  async function generate() {
    if (controller.current || result) return;
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/modules/mechanics/derive", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, signal: abort.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "生成失败，请稍后再试。");
      if (abort.signal.aborted) return;
      if (cache.size >= 50) cache.delete(cache.keys().next().value!);
      cache.set(payload, body.result);
      setResult(body.result);
    } catch (cause) {
      if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : "网络异常，请稍后再试。");
    } finally {
      controller.current = null;
      if (!abort.signal.aborted) setLoading(false);
    }
  }
  return <div className="mmlab-derive">
    <button className="mmlab-btn" onClick={generate} disabled={loading || !!result}>
      {loading ? "正在生成简明解析…" : result ? "AI 解析已生成" : error ? "重试 AI 解析" : focused ? "解释我的预测" : stale ? "重新生成 AI 解析" : "生成 AI 解析"}
    </button>
    <p style={{ color: "#83829a", marginTop: 8 }}>仅点击时调用；相同参数复用结果。修改参数后需重新生成。</p>
    {error && <p role="alert">{error}</p>}
    {result && <section aria-label="AI 解题解析">
      {focused && result.coachingQuestion && <p><strong>试着想一想：</strong>{result.coachingQuestion}</p>}
      <p><strong>解题思路：</strong>{result.overview}</p>
      <ol>{result.steps.map(s => <li key={s.step}><strong>{s.law}</strong>：{s.explanation}<br /><code>{s.formula}</code></li>)}</ol>
      <p><strong>易错点：</strong>{result.pitfall}</p>
      <p style={{ color: "#83829a" }}>公式来自理论求解器；文字由 AI 生成，请结合模型条件核对。</p>
    </section>}
    {!focused && <details open={!result}><summary>标准推导（本地计算）</summary>
      <ol>{standard.map(s => <li key={s.step}><strong>{s.law}</strong> · {s.description}<br /><code>{s.formula}</code></li>)}</ol>
    </details>}
  </div>;
}
