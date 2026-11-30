"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from "react";
import { BookOpen, Check, Compass, NotebookPen, ArrowUpRight } from "lucide-react";
import type { MechanicsHandle } from "@/modules/mechanics/components/MechanicsLab";
import type { ExperimentConditions, ExperimentContext, MechanicsRecord } from "@/modules/mechanics/domain/experiment";
import type { LearningEventInput, WorkspaceProps } from "@/modules/workspace-contracts";
import { assessLearning } from "@/modules/learning/assess";
import MechanicsLearningSupport, { type MechanicsPracticeHandle } from "../components/MechanicsLearningSupport";
import { appendMechanicsLearningEvent, getMechanicsLearningSnapshot, subscribeMechanicsLearningEvents } from "../learning/store";
import { useBrowserDraft } from "../../shared/useBrowserDraft";
import "./workspace.css";

const MechanicsLab = dynamic(() => import("@/modules/mechanics/lab").then(module => module.MechanicsLab), {
  loading: () => <div className="st-mechanics-loading" role="status">正在加载力学实验台…</div>,
});

export type MechanicsWorkspaceProps = Omit<WorkspaceProps, "onRecord"> & {
  onRecord?: (record: MechanicsRecord) => void;
  restore?: { experiment: ExperimentConditions; id: number };
  initialConditions?: ExperimentConditions;
  onConditionsChange?: (experiment: ExperimentConditions) => void;
};

export default function MechanicsWorkspace({ active = true, initialState, onStateChange, onRecord, onLearningEvent, controlRef, restore, initialConditions, onConditionsChange }: MechanicsWorkspaceProps) {
  const [tab, setTab] = useState("experiment");
  const learningEvents = useSyncExternalStore(subscribeMechanicsLearningEvents, getMechanicsLearningSnapshot, getMechanicsLearningSnapshot);
  const [context, setContext] = useState<ExperimentContext>({ model: restore?.experiment.model ?? "incline", title: "斜面上的力与运动", parameters: {} });
  const [drafts, setDrafts] = useBrowserDraft<Record<string, string>>("science.mechanics.notes.v1", {});
  const notes = typeof drafts[context.model] === "string" ? drafts[context.model] : "";
  const lab = useRef<MechanicsHandle | null>(null);
  const practice = useRef<MechanicsPracticeHandle | null>(null);
  const learningSessionId = useRef("");
  const handleLearningEvent = useCallback((event: LearningEventInput) => {
    if (!learningSessionId.current) learningSessionId.current = crypto.randomUUID();
    appendMechanicsLearningEvent(event, learningSessionId.current);
    onLearningEvent?.(event);
  }, [onLearningEvent]);
  const assessments = assessLearning(learningEvents.filter((event) => event.type === "prediction.revealed"), "mechanics");
  const savedConditions = initialState?.module === "mechanics" ? initialState.state.conditions as ExperimentConditions | undefined : undefined;
  useImperativeHandle(controlRef, () => ({ pause: () => lab.current?.pause() }), []);
  useEffect(() => { if (!active) lab.current?.pause(); }, [active]);
  const onContextChange = useCallback((next: ExperimentContext) => {
    setContext(next);
    if (next.model !== "sandbox") {
      const conditions = { model: next.model as ExperimentConditions["model"], parameters: next.parameters };
      onConditionsChange?.(conditions);
      onStateChange?.({ module: "mechanics", schemaVersion: 1, experimentId: next.model, state: { conditions } });
    }
  }, [onConditionsChange, onStateChange]);
  function changeTab(next: string) {
    if (next !== "experiment") lab.current?.pause();
    setTab(next);
  }
  function saveNotes() {
    if (!notes.trim()) return;
    onRecord?.({ name: `${context.title} · 观察笔记`, detail: notes,
      mechanics: context.model === "sandbox" ? undefined : { model: context.model as ExperimentConditions["model"], parameters: context.parameters } });
  }
  return <section className="st-mechanics-workspace" aria-label="力学完整实验工作台">
    <div className="st-experiment-card st-mechanics-toolbar">
      <div className="st-card-top">
        <div className="st-inline-tabs" role="tablist" aria-label="力学工作台内容">
          <button role="tab" aria-selected={tab === "experiment"} className={tab === "experiment" ? "is-active" : ""} onClick={() => changeTab("experiment")}><Compass size={15}/>交互实验</button>
          <button role="tab" aria-selected={tab === "notes"} className={tab === "notes" ? "is-active" : ""} onClick={() => changeTab("notes")}><NotebookPen size={15}/>观察笔记{notes && <i/>}</button>
          <button role="tab" aria-selected={tab === "goals"} className={tab === "goals" ? "is-active" : ""} onClick={() => changeTab("goals")}><BookOpen size={15}/>学习目标</button>
        </div>
        <a href="/mechanics" className="st-mechanics-standalone">独立页面<ArrowUpRight size={13}/></a>
      </div>
      {tab === "notes" && <div className="st-notes-panel"><NotebookPen size={26}/><h3>{context.title} · 观察笔记</h3><p>实验已暂停。草稿自动保存到本机；返回实验后点击继续播放。</p>
        <textarea aria-label="力学观察笔记" value={notes} onChange={event => setDrafts(previous => ({ ...previous, [context.model]: event.target.value }))} placeholder="记录本次实验的条件、观察证据与结论……"/>
        <button className="st-primary-button" disabled={!notes.trim()} onClick={saveNotes}><Check size={15}/>保存观察</button>
      </div>}
      {tab === "goals" && <div className="st-goals-panel"><span className="st-feature-icon"><BookOpen size={23}/></span><h3>用实验与证据理解力和运动</h3>
        <p>选择斜面、滑轮、小车碰撞或弹簧模型，完成预测、观察与解释；也可以在自由搭建中探索。</p>
        {["基于当前条件提出预测，观察后再揭晓", "保存两组实验作对照，注意控制变量", "区分理论值与实时读数，用因果推导解释结论"].map((goal, i) => <div className="st-goal-row" key={goal}><span>0{i + 1}</span>{goal}<Check size={15}/></div>)}
        <button className="st-secondary-button" onClick={() => changeTab("experiment")}>回到实验</button>
      </div>}
    </div>
    <div hidden={tab !== "experiment"}><MechanicsLab key={restore?.id ?? "default"} initialExperiment={restore?.experiment ?? savedConditions ?? initialConditions} appearance="studio" active={active && tab === "experiment"} controlRef={lab} onContextChange={onContextChange} onRecord={onRecord} onLearningEvent={handleLearningEvent} onTargetedPractice={(misconception) => practice.current?.startInclineCheck(misconception)}/></div>
    <MechanicsLearningSupport controlRef={practice} events={learningEvents} assessments={assessments} parameters={context.parameters} onLearningEvent={handleLearningEvent} onRecommendedExperiment={(misconception) => {
      setTab("experiment");
      lab.current?.openInclineGuidance(misconception);
    }}/>
  </section>;
}
