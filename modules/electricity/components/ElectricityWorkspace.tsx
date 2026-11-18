"use client";
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { ModuleSnapshot, WorkspaceProps } from "../../workspace-contracts";
import "./workspace.css";
import { useBrowserDraft } from "../../shared/useBrowserDraft";

const prefix = "/api/electricity/backend";
export default function ElectricityWorkspace({ active = true, initialState, onStateChange, onRecord, onLearningEvent, controlRef }: WorkspaceProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [status, setStatus] = useState<"checking" | "ready" | "error">("checking");
  const [retry, setRetry] = useState(0);
  const [entry, setEntry] = useState(() => initialState?.module === "electricity" && /^[\w-]+$/.test(initialState.experimentId) ? `/q/${initialState.experimentId}` : "/");
  const [generation, setGeneration] = useState(0);
  const [saved, setSaved] = useState("");
  const [tab, setTab] = useState("experiment");
  const [notes, setNotes] = useBrowserDraft<string>("science.notes.electricity", "");
  const send = useCallback((message: object) => frame.current?.contentWindow?.postMessage(message, window.location.origin), []);
  const pause = useCallback(() => send({ type: "science:active", active: false }), [send]);
  useImperativeHandle(controlRef, () => ({ pause }), [pause]);
  useEffect(() => { send({ type: "science:active", active: active && tab === "experiment" }); }, [active, tab, send]);
  useEffect(() => {
    const abort = new AbortController();
    fetch(prefix + "/health", { signal: abort.signal }).then(async response => {
      if (!response.ok || !(await response.json()).ok) throw Error(); setStatus("ready");
    }).catch(() => { if (!abort.signal.aborted) setStatus("error"); });
    return () => abort.abort();
  }, [retry]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "science:electricity:notice" && typeof event.data.text === "string") setSaved(event.data.text);
      if (event.data?.type === "science:electricity:learning-event") {
        const candidate = event.data.event;
        if (candidate && typeof candidate.knowledgeId === "string" && (candidate.outcome === "correct" || candidate.outcome === "incorrect")) {
          onLearningEvent?.({ type: "answer.submitted", knowledgeId: candidate.knowledgeId, outcome: candidate.outcome, misconceptionId: typeof candidate.misconceptionId === "string" ? candidate.misconceptionId : undefined });
        }
      }
      if (event.data?.type === "science:electricity:ready") {
        send({ type: "science:active", active: active && tab === "experiment" });
        if (initialState?.module === "electricity") send({ type: "science:restore", snapshot: initialState });
      }
      if (event.data?.type === "science:electricity:state") {
        const snapshot = event.data.snapshot as ModuleSnapshot;
        if (snapshot?.module !== "electricity" || snapshot.schemaVersion !== 1 || !/^[\w-]+$/.test(snapshot.experimentId)) return;
        onStateChange?.(snapshot);
        if (event.data.save) {
          onRecord?.({ name: `电学 · ${snapshot.experimentId}`, detail: `电学实验条件：${JSON.stringify(snapshot.state)}；恢复时重新计算，不恢复历史答题进度。`, experiment: snapshot });
          setSaved("已保存当前题目及参数，恢复时从新的答题过程开始。");
        }
      }
    };
    window.addEventListener("message", receive); return () => window.removeEventListener("message", receive);
  }, [active, tab, initialState, onRecord, onStateChange, onLearningEvent, send]);
  return <section className="electricity-workspace" aria-label="电学完整实验工作台">
    <div className="electricity-toolbar"><div><strong>CircuTutor · 电学实验台</strong><p>电路仿真、答题诊断与后续练习，保留原有完整流程。</p></div><nav aria-label="电学功能入口">{[["/", "题目库"], ["/study", "学习实验"], ["/expert_review", "专家评价"]].map(([path, label]) => <button key={path} onClick={() => { setTab("experiment"); setEntry(path); setGeneration(n => n + 1); }}>{label}</button>)}<button aria-pressed={tab === "notes"} onClick={() => setTab("notes")}>观察笔记</button><button aria-pressed={tab === "goals"} onClick={() => setTab("goals")}>学习目标</button><button disabled={status !== "ready"} onClick={() => send({ type: "science:request-state", save: true })}>保存实验条件</button></nav></div>
    {tab !== "experiment" && <div className="electricity-notes"><button onClick={() => setTab("experiment")}>返回当前实验</button>{tab === "notes" ? <><h3>电学观察笔记</h3><p>实验动画已暂停；原工作台的笔记仍保留，草稿自动保存到本机。</p><textarea aria-label="电学观察笔记" value={notes} onChange={event => setNotes(event.target.value)}/><button disabled={!notes.trim()} onClick={() => { onRecord?.({ name: "电学 · 观察笔记", detail: notes }); setSaved("已保存电学观察笔记"); }}>保存观察</button></> : <><h3>电学学习目标</h3><ul><li>理解并联电路中各支路的独立性。</li><li>根据电路连接与开关状态，判断电压、电流及功率的变化。</li><li>用实验对比和因果推导检验预测，并通过后续练习巩固。</li></ul></>}</div>}
    {saved && <p role="status">{saved}</p>}
    {status === "checking" && <p role="status">正在连接电学服务…</p>}
    {status === "error" && <div role="alert"><p>电学服务尚未连接。请启动项目附带的电学服务后重试。</p><button onClick={() => { setStatus("checking"); setRetry(n => n + 1); }}>重新连接</button></div>}
    <div hidden={tab !== "experiment"}>{status === "ready" && <iframe ref={frame} key={`${entry}:${generation}`} src={prefix + entry} title="电学实验与学习活动" onLoad={() => send({ type: "science:active", active: active && tab === "experiment" })}/>}</div>
  </section>;
}
