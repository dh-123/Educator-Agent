"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Check, FlaskConical, LoaderCircle, MessageSquareText } from "lucide-react";
import { reaction, type LearningPlan } from "@/modules/chemistry/domain/catalog";
import ChemCorrectorStudio from "./ChemCorrectorStudio";
import AdaptivePractice from "./AdaptivePractice";
import { chemistryRequest, sessionSchema, type LearningSession } from "../client";
import type { LearningEventInput } from "@/modules/workspace-contracts";
import type { ModuleSnapshot } from "@/modules/workspace-contracts";
import "../styles/learning.css";

const SESSION_KEY = "intelligent-tutor:chemistry-session:v1";
type PlanResponse = {status: "matched"; plan: LearningPlan} | {status: "unsupported" | "clarify"; message: string};

export default function ChemistryWorkspace({ onSave, onLearningEvent, initialState, onStateChange }: {onSave: (detail: string) => void; onLearningEvent?: (event: LearningEventInput) => void; initialState?: ModuleSnapshot; onStateChange?: (snapshot: ModuleSnapshot) => void}) {
  const [input, setInput] = useState("");
  const [plan, setPlan] = useState<LearningPlan | null>(null);
  const [active, setActive] = useState<LearningSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const versionRef = useRef(0);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const restored = initialState?.module === "chemistry" ? sessionSchema.safeParse(initialState.state.session) : null;
        const raw = localStorage.getItem(SESSION_KEY);
        if (restored?.success) setActive(restored.data);
        else if (raw) { const parsed = sessionSchema.safeParse(JSON.parse(raw)); if (parsed.success) setActive(parsed.data); }
      } catch { setStorageError(true); }
      setLoaded(true);
    });
    return () => { cancelAnimationFrame(frame); requestRef.current?.abort(); };
  }, [initialState]);

  useEffect(() => {
    if (!loaded || !active) return;
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(active)); }
    catch { /* The active lesson remains usable; persistence failure is reported during startup or confirmation. */ }
  }, [loaded, active]);

  async function resolvePlan() {
    if (busy || !loaded || input.trim().length < 2) return;
    requestRef.current?.abort();
    const controller = new AbortController(); requestRef.current = controller;
    const version = ++versionRef.current;
    setBusy(true); setError(""); setPlan(null);
    try {
      const result = await chemistryRequest<PlanResponse>({ action: "plan", input: input.trim() }, controller.signal);
      if (version !== versionRef.current) return;
      if (result.status === "matched") setPlan(result.plan);
      else setError(result.message);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "本次解析未完成，请重试。");
    } finally { if (version === versionRef.current) setBusy(false); }
  }

  function previewLesson() {
    requestRef.current?.abort(); versionRef.current++; setBusy(false); setError("");
    setInput(reaction.title);
    setPlan({ id: crypto.randomUUID(), templateId: reaction.id, request: reaction.title, goal: "区分溶液颜色与沉淀现象，用化学知识和观察证据说明判断。", source: "catalog", reaction });
  }

  function confirmPlan() {
    if (!plan) return;
    const session = sessionSchema.parse(plan);
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { setStorageError(true); }
    onStateChange?.({ module: "chemistry", schemaVersion: 1, experimentId: session.templateId, state: { session } });
    setActive(session); setPlan(null);
  }

  return <div className="cl-workspace">
    <section className="cl-entry" aria-labelledby="cl-entry-heading">
      <div className="cl-entry-heading"><span><MessageSquareText size={20}/></span><div><small>START WITH A QUESTION</small><h2 id="cl-entry-heading">想了解哪个化学反应？</h2><p>用自己的话提出问题，让观察成为理解的开始。</p></div></div>
      <form className="cl-input-row" onSubmit={(event) => { event.preventDefault(); if (input.trim().length >= 2) void resolvePlan(); }}>
        <label className="cc-sr-only" htmlFor="cl-request">想学习的化学反应</label>
        <input id="cl-request" maxLength={500} value={input} onChange={(event) => { requestRef.current?.abort(); versionRef.current++; setBusy(false); setPlan(null); setInput(event.target.value); setError(""); }} placeholder="例如：硫酸铜与氢氧化钠反应，我想知道怎样判断产生了沉淀"/>
        <button className="cc-button" disabled={busy || input.trim().length < 2 || !loaded}>{busy ? <LoaderCircle className="cl-spin" size={16}/> : <ArrowRight size={16}/>} {busy ? "正在整理学习方案" : "生成学习方案"}</button>
      </form>
      <div className="cl-entry-bottom"><span>当前开放课题</span><button onClick={previewLesson}><FlaskConical size={13}/>{reaction.title}<ArrowRight size={12}/></button>{active && <span className="cl-active-lesson"><Check size={13}/>当前课程已保留</span>}</div>
      {error && <div className="cl-error" role="alert">{error}<button onClick={previewLesson}>查看已开放课题</button></div>}
      {storageError && <p className="cl-storage-note" role="status">此浏览器无法保存学习草稿，离开页面可能丢失本次内容。</p>}
      {plan && <div className="cl-plan" aria-label="待确认的化学学习方案">
        <div className="cl-plan-heading"><span><Check size={16}/>反应方案已核验</span><small>{plan.source === "model" ? "根据你的问题整理" : "本课学习方案"}</small></div>
        <h3>{reaction.title}</h3><div className="cl-plan-equation">{reaction.equation}</div>
        <dl><div><dt>实验情境</dt><dd>{reaction.conditions}</dd></div><div><dt>反应初始状态</dt><dd>{reaction.initialState}</dd></div><div><dt>学习目标</dt><dd>{plan.goal}</dd></div></dl>
        <div className="cl-plan-footer"><span><BookOpen size={15}/>本次使用反应图片开展观察与对照学习</span><button className="cc-button" onClick={confirmPlan}>确认方案，开始学习<ArrowRight size={15}/></button></div>
      </div>}
    </section>
    {active ? <ChemCorrectorStudio key={active.id} storageKey={`intelligent-tutor:chemcorrector:${active.id}`} onSave={onSave} practice={<AdaptivePractice session={active} onLearningEvent={onLearningEvent}/>}/>
      : <div className="cl-welcome"><span><FlaskConical size={30}/></span><h3>从一句好奇，走进一次反应。</h3><p>确认实验方案后，先留下自己的观察，再比较材料、解释现象。</p><div><span>01 确认反应</span><ArrowRight size={14}/><span>02 观察与对照</span><ArrowRight size={14}/><span>03 知识点练习</span></div></div>}
  </div>;
}
