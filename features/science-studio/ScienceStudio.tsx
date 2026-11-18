"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowRight, ArrowUpRight, Atom, Beaker, Bell,
  BookOpen, Bookmark, ChartNoAxesCombined, Check, CheckCheck, ChevronDown,
  ChevronRight, CircleHelp, Clock3, Compass,
  FlaskConical, GraduationCap, Layers3, Lightbulb, Maximize2, Menu, MessageCircle,
  Minus, MoreHorizontal, Network, NotebookPen, Pause, Play, Plus,
  RotateCcw, Route, Search, ShieldCheck, Sparkles, Upload,
  Users, X, Zap, type LucideIcon,
} from "lucide-react";
import ExperimentScene from "./ExperimentScene";
import MechanicsWorkspace from "./MechanicsWorkspace";
import { ElectricityWorkspace } from "@/modules/electricity/workspace";
import ChemistryWorkspace from "@/modules/chemistry/workspace";
import type { ModuleId, ModuleSnapshot, WorkspaceRecord } from "@/modules/workspace-contracts";
import type { LearningEvent, LearningEventInput } from "@/modules/workspace-contracts";
import { assessLearning } from "@/modules/learning/assess";
import { INTEGRATED_MECHANICS, INTEGRATED_ELECTRICITY, INTEGRATED_CHEMISTRY } from "./config";
import { useBrowserDraft } from "./useBrowserDraft";
import type { ExperimentConditions, MechanicsRecord } from "@/modules/mechanics/domain/experiment";
import { lessons, subjects } from "@/modules/registry";
import type { Subject } from "@/modules/contracts";

type View = "overview" | "lab" | "path" | "records" | "teacher";

type Modal = "search" | "upload" | "framework" | "activity" | "help" | null;
type LearningRecord = MechanicsRecord & { experiment?: ModuleSnapshot; subject: Subject; time: string; createdAt?: number };
const subjectIcons: Record<Subject, LucideIcon> = { electricity: Zap, mechanics: Compass, chemistry: FlaskConical };
const navItems: { id: View; title: string; icon: LucideIcon }[] = [
  { id: "overview", title: "学习空间", icon: BookOpen },
  { id: "lab", title: "实验工作台", icon: Compass },
  { id: "path", title: "学习路径", icon: Route },
  { id: "records", title: "探索记录", icon: NotebookPen },
];

export default function ScienceStudio({ initialSubject = "electricity" }: { initialSubject?: Subject }) {
  const [view, setView] = useState<View>("lab");
  const [subject, setSubject] = useState<Subject>(initialSubject);
  const [running, setRunning] = useState(true);
  const [connected, setConnected] = useState(true);
  const [value, setValue] = useState(subjects[initialSubject].initial);
  const [selected, setSelected] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [step, setStep] = useState(0);
  const [sceneTab, setSceneTab] = useState("experiment");
  const [modal, setModal] = useState<Modal>(null);
  const [toast, setToast] = useState("");
  const [zoom, setZoom] = useState(100);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [uploadName, setUploadName] = useState("");
  const [activityName, setActivityName] = useState("");
  const [activities, setActivities] = useState<string[]>(["并联电路：一次支路探索", "从电流路径理解串联电路", "灯泡亮度与电功率"]);
  const [records, setRecords] = useBrowserDraft<LearningRecord[]>("science.records.v1", []);
  const [snapshots, setSnapshots] = useBrowserDraft<Record<ModuleId, ModuleSnapshot | null>>("science.module-snapshots.v1", { mechanics: null, electricity: null, chemistry: null });
  const [learningEvents, setLearningEvents] = useState<LearningEvent[]>([]);
  const learningSessionIds = useRef<Partial<Record<ModuleId, string>>>({});
  const [notes, setNotes] = useBrowserDraft<string>(`science.notes.${subject}.v1`, "");
  const [mechanicsRestore, setMechanicsRestore] = useState<{ experiment: ExperimentConditions; id: number }>();
  const [electricityRestore, setElectricityRestore] = useState<{ state: ModuleSnapshot; id: number }>();
  const [mechanicsResume, setMechanicsResume] = useBrowserDraft<ExperimentConditions | null>("science.mechanics.conditions.v1", null);
  const modalRef = useRef<HTMLDivElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const data = subjects[subject];
  const assessments = assessLearning(learningEvents, subject);
  const integratedMechanics = INTEGRATED_MECHANICS && subject === "mechanics";
  const integratedElectricity = INTEGRATED_ELECTRICITY && subject === "electricity";
  const integratedChemistry = INTEGRATED_CHEMISTRY && subject === "chemistry";
  function saveElectricityRecord(record: WorkspaceRecord) {
    setRecords(previous => [{ ...record, subject: "electricity" as const, time: "刚刚", createdAt: Date.now() }, ...previous].slice(0, 100));
    setToast("已保存电学实验条件到本机");
  }
  const isPreview = (key: Subject) => subjects[key].preview && !(
    (INTEGRATED_MECHANICS && key === "mechanics") ||
    (INTEGRATED_ELECTRICITY && key === "electricity") ||
    (INTEGRATED_CHEMISTRY && key === "chemistry")
  );
  function saveMechanicsRecord(record: MechanicsRecord) {
    setRecords(previous => [{ ...record, subject: "mechanics", time: "刚刚", createdAt: Date.now() }, ...previous].slice(0, 100) as LearningRecord[]);
    setToast("已保存探索记录到本机");
  }
  function saveChemistryRecord(record: WorkspaceRecord) {
    setRecords(previous => [{ ...record, subject: "chemistry" as const, time: "刚刚", createdAt: Date.now() }, ...previous].slice(0, 100));
    setToast("已保存化学观察与推理记录到本机");
  }
  function receiveLearningEvent(module: Subject, event: LearningEventInput) {
    const sessionId = learningSessionIds.current[module] ?? (learningSessionIds.current[module] = crypto.randomUUID());
    setLearningEvents((previous) => [...previous, { ...event, id: crypto.randomUUID(), module, sessionId, occurredAt: Date.now() }].slice(-120));
  }
  const saveModuleSnapshot = useCallback((module: ModuleId, snapshot: ModuleSnapshot) => {
    if (snapshot.module !== module || snapshot.schemaVersion !== 1) return;
    setSnapshots((previous) => ({ ...previous, [module]: snapshot }));
  }, [setSnapshots]);
  const saveMechanicsSnapshot = useCallback((snapshot: ModuleSnapshot) => saveModuleSnapshot("mechanics", snapshot), [saveModuleSnapshot]);
  const saveElectricitySnapshot = useCallback((snapshot: ModuleSnapshot) => saveModuleSnapshot("electricity", snapshot), [saveModuleSnapshot]);
  const saveChemistrySnapshot = useCallback((snapshot: ModuleSnapshot) => saveModuleSnapshot("chemistry", snapshot), [saveModuleSnapshot]);
  function openRecord(record: LearningRecord) {
    openLesson(record.subject);
    if (record.experiment?.module === "electricity") setElectricityRestore(previous => ({ state: record.experiment!, id: (previous?.id ?? 0) + 1 }));
    if (record.mechanics) {
      setMechanicsRestore(previous => ({ experiment: record.mechanics!, id: (previous?.id ?? 0) + 1 }));
      setToast("已恢复实验条件；运动从初态开始，并非历史视频回放。");
    }
  }

  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 3400); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    if (!modal) return;
    const before = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModal(null);
      if (event.key === "Tab" && modalRef.current) {
        const nodes = Array.from(modalRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, textarea, select, [tabindex="0"]'));
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("keydown", close); before?.focus(); };
  }, [modal]);

  function chooseSubject(next: Subject) {
    setMechanicsRestore(undefined);
    setSubject(next); setValue(subjects[next].initial); setSelected(null); setSubmitted(false);
    setShowHint(false); setStep(0); setRunning(true); setConnected(true); setReply(""); setSceneTab("experiment"); setZoom(100);
  }
  function navigate(next: View) { setView(next); setMobileNav(false); }
  function openLesson(next: Subject) { chooseSubject(next); navigate("lab"); setModal(null); }
  function reset() { chooseSubject(subject); setToast("实验已回到初始状态"); }
  function saveRecord() {
    setRecords(old => [{ name: data.title, subject, detail: submitted ? "已完成预测，保存当前观察" : "保存当前实验快照", time: "刚刚" }, ...old]);
    setToast("已保存到本次会话的探索记录");
  }
  function submitPrediction() {
    if (selected === null) return;
    setSubmitted(true); setStep(1);
    setRecords(old => [{ name: data.title, subject, detail: selected === data.correct ? "预测正确 · 进入探索" : "已提交预测 · 继续验证", time: "刚刚" }, ...old]);
  }
  function sendMessage() {
    if (!message.trim()) return;
    setReply(`关于“${message.trim()}”，可以先回到当前实验：${data.hint}`);
    setMessage("");
  }
  function stepTo(next: number) {
    if (next > 0 && !submitted) { setToast("先在右侧完成预测，再开始探索"); return; }
    setStep(next);
    if (next === 2) setSceneTab("goals");
  }

  const viewName = view === "teacher" ? "教师空间" : navItems.find(n => n.id === view)?.title;
  const pageTitle = view === "lab" ? integratedMechanics ? "力学实验工作台" : integratedElectricity ? "电学实验工作台" : integratedChemistry ? "化学学习工作台" : data.title : view === "overview" ? "每一个问题，都可以亲手探索。" : view === "path" ? "循着问题，找到你的学习路径。" : view === "records" ? "把每一次发现，留在这里。" : "看见课堂里的每一步探索。";

  return (
    <div className={`st-app st-subject-${subject}`}>
      {mobileNav && <button className="st-nav-scrim" aria-label="关闭导航" onClick={() => setMobileNav(false)} />}
      <aside className={`st-sidebar ${mobileNav ? "is-open" : ""}`}>
        <button className="st-brand" onClick={() => navigate("overview")} aria-label="智慧教材学习空间首页">
          <span className="st-brand-symbol"><span/><span/><span/><span/></span>
          <span><strong>智慧教材<span className="st-brand-dot">.</span></strong><small>SCIENCE, DISCOVERED.</small></span>
        </button>
        <button className="st-space-picker" onClick={() => setModal("framework")}><span className="st-space-icon"><Layers3 size={17}/></span><span>科学探索空间<small>Science learning studio</small></span><ChevronDown size={14}/></button>
        <div className="st-nav-label">我的学习</div>
        <nav aria-label="主导航">{navItems.map(({id,title,icon:Icon}) => <button key={id} onClick={() => navigate(id)} className={`st-nav-item ${view === id ? "is-active" : ""}`}><Icon size={18}/><span>{title}</span>{id === "lab" && <span className="st-nav-dot"/>}{id === "records" && records.length > 0 && <span className="st-nav-count">{records.length}</span>}</button>)}</nav>
        <div className="st-nav-label st-subject-nav-label">学科工作室</div>
        <div className="st-subject-links">{(Object.keys(subjects) as Subject[]).map(key => { const Icon=subjectIcons[key]; return <button key={key} className={`st-subject-link ${subject===key && view==="lab" ? "is-current" : ""}`} onClick={() => openLesson(key)}><span className={`st-small-subject-icon ${key}`}><Icon size={16}/></span><span>{subjects[key].product}</span>{isPreview(key) && <small>预览</small>}</button>; })}</div>
        <div className="st-sidebar-bottom">
          <button className={`st-nav-item ${view === "teacher" ? "is-active" : ""}`} onClick={() => navigate("teacher")}><GraduationCap size={18}/><span>教师空间</span><ArrowUpRight size={14}/></button>
          <button className="st-nav-item" onClick={() => setModal("help")}><CircleHelp size={18}/><span>使用指南</span></button>
          <div className="st-sidebar-note"><span className="st-note-orbit"><Atom size={21}/></span><p>保持好奇，<br/>让理解自然发生。</p><span className="st-note-decoration"/></div>
          <button className="st-profile" onClick={() => setToast("学习内容保留在本次会话")}><span className="st-avatar">知</span><span><strong>探索者</strong><small>今天也有新发现</small></span><MoreHorizontal size={17}/></button>
        </div>
      </aside>

      <div className="st-shell">
        <header className="st-topbar">
          <div className="st-breadcrumb"><button className="st-mobile-menu st-icon-button" aria-label="打开导航" onClick={() => setMobileNav(true)}><Menu size={20}/></button><span>学习空间</span><ChevronRight size={13}/><strong>{viewName}</strong>{view === "lab" && <><ChevronRight size={13}/><span>{data.name}</span></>}</div>
          <div className="st-top-actions"><span className="st-prototype-label"><span/>科学学习</span><button className="st-search-trigger" onClick={() => { setQuery(""); setModal("search"); }}><Search size={15}/><span>寻找一个科学问题</span><kbd>⌕</kbd></button><button className="st-icon-button st-notification" aria-label="查看通知" onClick={() => setToast("并联电路探索活动已准备就绪")}><Bell size={18}/><i/></button><span className="st-top-divider"/><button className="st-view-switch" onClick={() => navigate(view === "teacher" ? "lab" : "teacher")}><Users size={15}/>{view === "teacher" ? "学生视图" : "教师视图"}<ChevronDown size={13}/></button></div>
        </header>

        <main className="st-main">
          <div className="st-page-heading"><div><div className="st-eyebrow">{view === "lab" ? <><span className="st-eyebrow-dot"/>{data.eyebrow}</> : view === "teacher" ? "TEACHER SPACE / 教学管理" : "LEARN AT YOUR OWN PACE / 自主探索"}</div><h1>{pageTitle}</h1><p>{view === "lab" ? integratedMechanics ? "从预测到验证，在斜面、滑轮、碰撞与弹簧实验中理解力和运动。" : data.description : view === "teacher" ? "组织有目标的学习活动，关注每一位学生的理解过程。" : view === "overview" ? "在电路、运动和反应中，让知识变成自己的发现。" : view === "path" ? "从观察到解释，每一步都有清晰的目标。" : "实验快照、预测与笔记，串联起你的理解过程。"}</p></div><div className="st-heading-actions">{view === "teacher" ? <><span className="st-demo-data">课堂概览</span><button className="st-primary-button" onClick={() => setModal("activity")}><Plus size={16}/>创建学习活动</button></> : <><button className="st-secondary-button" onClick={() => setModal("upload")}><Upload size={15}/>从题目开始</button><button className="st-heading-help st-icon-button" aria-label="查看工作台指南" onClick={() => setModal("help")}><CircleHelp size={19}/></button></>}</div></div>

          {view !== "teacher" && <div className="st-subject-tabs" role="tablist" aria-label="学科切换">{(Object.keys(subjects) as Subject[]).map(key => { const Icon=subjectIcons[key]; return <button key={key} role="tab" aria-selected={subject===key} className={`st-subject-tab ${subject===key ? "is-active" : ""}`} onClick={() => { chooseSubject(key); if(view !== "overview") navigate("lab"); }}><span className={`st-tab-icon ${key}`}><Icon size={17}/></span><strong>{subjects[key].name}</strong><span className="st-subject-product">{subjects[key].product}</span>{isPreview(key) ? <small>预览</small> : <span className="st-ready-dot"/>}</button>;})}<span className="st-tabs-description"><Network size={13}/>一个空间，多种科学视角</span></div>}

          {view === "lab" && integratedMechanics && <MechanicsWorkspace
            active={view === "lab"}
            initialState={snapshots.mechanics ?? undefined}
            onStateChange={saveMechanicsSnapshot}
            restore={mechanicsRestore} initialConditions={mechanicsResume ?? undefined} onConditionsChange={setMechanicsResume}
            onRecord={saveMechanicsRecord}
            onLearningEvent={(event) => receiveLearningEvent("mechanics", event)}
          />}

          {/* Original preview workspace retained verbatim for rollback via INTEGRATED_MECHANICS. */}
          {view === "lab" && integratedElectricity && <ElectricityWorkspace key={electricityRestore?.id ?? "default"} active={view === "lab"} initialState={electricityRestore?.state ?? snapshots.electricity ?? undefined} onStateChange={saveElectricitySnapshot} onRecord={saveElectricityRecord} onLearningEvent={(event) => receiveLearningEvent("electricity", event)}/>}
          {view === "lab" && integratedChemistry && <ChemistryWorkspace active={view === "lab"} initialState={snapshots.chemistry ?? undefined} onStateChange={saveChemistrySnapshot} onRecord={saveChemistryRecord} onLearningEvent={(event) => receiveLearningEvent("chemistry", event)}/>}
          {view === "lab" && subject !== "mechanics" && assessments.length > 0 && <section className="st-learning-support" aria-live="polite" aria-label="个性化学习建议">
            <strong>学习状态提示</strong>
            {assessments.map((assessment) => <div key={assessment.knowledgeId}>
              <h3>{assessment.summary}</h3>
              <p>{assessment.evidence} 系统暂将其视为需要巩固的线索（置信度 {Math.round(assessment.confidence * 100)}%），不是对能力的定论。</p>
              <p><b>建议：</b>{assessment.intervention}</p>
            </div>)}
          </section>}
          {/* Original generic chemistry preview remains available through INTEGRATED_CHEMISTRY=false. */}
          {view === "lab" && !integratedMechanics && !integratedElectricity && !integratedChemistry && <div className="st-workspace-grid">
            <section className="st-lab-column">
              <div className="st-learning-steps" aria-label="学习阶段">{["提出预测", "探索验证", "解释规律"].map((label,i) => <button key={label} onClick={() => stepTo(i)} className={`${step===i ? "is-active" : ""} ${step>i ? "is-complete" : ""}`}><span>{step>i ? <Check size={13}/> : `0${i+1}`}</span><strong>{label}</strong>{i<2 && <i/>}</button>)}<span className="st-step-time"><Clock3 size={13}/>约 15 分钟</span></div>
              <div className="st-experiment-card">
                <div className="st-card-top"><div className="st-inline-tabs"><button className={sceneTab==="experiment" ? "is-active" : ""} onClick={() => setSceneTab("experiment")}><Compass size={15}/>交互实验</button><button className={sceneTab==="notes" ? "is-active" : ""} onClick={() => setSceneTab("notes")}><NotebookPen size={15}/>观察笔记{notes && <i/>}</button><button className={sceneTab==="goals" ? "is-active" : ""} onClick={() => setSceneTab("goals")}><BookOpen size={15}/>学习目标</button></div><button className="st-icon-button" aria-label="保存实验快照" onClick={saveRecord}><Bookmark size={16}/></button></div>
                {sceneTab==="experiment" ? <>
                  <div className="st-canvas"><div className="st-canvas-heading"><span><i/>{data.sceneTitle}</span><span className="st-canvas-badge">{data.preview ? "实验探索" : "互动实验"}</span></div><div className="st-svg-holder" style={{"--scene-zoom":zoom/100} as CSSProperties}><ExperimentScene subject={subject} running={running} connected={connected} value={value} onToggle={() => setConnected(v=>!v)}/></div><div className="st-scene-caption"><span className="st-legend-dot"/>{data.legend}<span className="st-scene-caption-divider"/>{data.sceneHelp}</div><div className="st-canvas-zoom"><button aria-label="缩小场景" onClick={() => setZoom(v=>Math.max(80,v-10))}><Minus size={13}/></button><span>{zoom}%</span><button aria-label="放大场景" onClick={() => setZoom(v=>Math.min(120,v+10))}><Plus size={13}/></button><button aria-label="恢复场景尺寸" onClick={() => setZoom(100)}><Maximize2 size={12}/></button></div><div className="st-playback"><button className="st-play-button" onClick={() => setRunning(v=>!v)}>{running ? <Pause size={14} fill="currentColor"/> : <Play size={14} fill="currentColor"/>}{running ? "暂停" : "播放"}</button><button className="st-reset-button" onClick={reset}><RotateCcw size={14}/>重置</button></div></div>
                  <div className="st-parameter-strip"><div className="st-parameter"><div><span>{data.parameter}</span><strong>{value.toFixed(data.precision)} <small>{data.unit}</small></strong></div><input aria-label={data.parameter} type="range" min={data.min} max={data.max} step={data.step} value={value} onChange={event=>setValue(Number(event.target.value))}/><div className="st-range-ticks"><span>{data.min} {data.unit}</span><span>{data.max} {data.unit}</span></div></div><span className="st-parameter-divider"/><div className="st-switch-parameter"><div><span>{data.action}</span><button role="switch" aria-checked={connected} aria-label={data.action} className={`st-toggle ${connected ? "is-on" : ""}`} onClick={() => setConnected(v=>!v)}><span/></button></div><p><i className={connected ? "is-on" : ""}/>{connected ? data.active : data.inactive}<span>{data.switchHelp}</span></p></div></div>
                </> : sceneTab==="notes" ? <div className="st-notes-panel"><NotebookPen size={26}/><h3>记下你观察到的变化</h3><p>一次操作，一个发现。你注意到了什么？</p><textarea aria-label="观察笔记" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="例如：断开 S₂ 后，我观察到……"/><button className="st-primary-button" onClick={()=>{saveRecord();setToast("观察笔记已保存在当前会话");}}><Check size={15}/>保存观察</button></div> : <div className="st-goals-panel"><span className="st-feature-icon"><BookOpen size={23}/></span><h3>{data.goal}</h3><p>完成本次探索后，试着用自己的话解释现象，并用实验中的证据支持你的判断。</p>{["明确要观察的对象与条件", "改变一个条件，记录发生的变化", "用观察到的证据解释你的结论"].map((text,i)=><div className="st-goal-row" key={text}><span>0{i+1}</span>{text}<Check size={15}/></div>)}<button className="st-secondary-button" onClick={()=>setSceneTab("experiment")}>回到实验<ArrowRight size={15}/></button></div>}
                <div className="st-experiment-footer"><ShieldCheck size={13}/><span>{data.preview ? "学科扩展实验探索" : "理想条件下的电路示意"}</span><button onClick={saveRecord}>保存快照<ArrowUpRight size={12}/></button></div>
              </div>
              <div className="st-below-lab"><div className="st-observation-prompt"><span className="st-feature-icon"><Lightbulb size={20}/></span><div><h3>这一次，带着问题观察</h3><p>{data.observationPrompt}</p></div><button aria-label="查看观察提示" onClick={()=>setShowHint(v=>!v)}><ArrowUpRight size={18}/></button></div><div className="st-concept-bar"><span>本课概念</span>{data.tags.map(tag=><button key={tag} onClick={()=>{setSceneTab("goals");setToast(`查看「${tag}」对应的学习目标`);}}>{tag}</button>)}</div></div>
            </section>

            <aside className="st-tutor-panel"><div className="st-tutor-heading"><span className="st-tutor-logo"><Sparkles size={17}/></span><strong>学习引导</strong><span className="st-tutor-status"><i/>随时陪你探索</span></div><div className="st-tutor-body"><div className="st-tutor-message-heading"><span>{data.product}</span><small>你的科学学习伙伴</small></div><div className="st-tutor-greeting">{submitted ? "你已经提出了自己的预测。现在动手试一试，看看观察是否支持你的判断。" : "先不急着操作。一起从一个小问题开始，做出你的预测。"}</div><div className="st-question-number">思考一下<span>01 / 03</span></div><h2 className="st-question">{data.question}</h2><div className="st-answer-options">{data.options.map((answer,i)=><button key={answer} onClick={()=>{if(!submitted)setSelected(i);}} disabled={submitted} aria-pressed={selected===i} className={`${selected===i ? "is-selected" : ""} ${submitted&&i===data.correct ? "is-correct" : ""} ${submitted&&selected===i&&i!==data.correct ? "is-incorrect" : ""}`}><span>{String.fromCharCode(65+i)}</span><strong>{answer}</strong>{submitted&&i===data.correct ? <Check size={15}/> : <i/>}</button>)}</div>{!submitted ? <button className="st-submit-button" disabled={selected===null} onClick={submitPrediction}>提交我的预测<ArrowRight size={15}/></button> : <div className="st-answer-feedback"><div><CheckCheck size={17}/><strong>{selected===data.correct ? "预测正确，再用实验验证" : "让实验帮助你重新判断"}</strong></div><p>{data.explanation}</p><button onClick={()=>{setStep(2);setSceneTab("goals");}}>整理我的发现<ArrowRight size={13}/></button></div>}<button className="st-hint-button" onClick={()=>setShowHint(v=>!v)}><Lightbulb size={14}/>{showHint ? "收起提示" : "给我一点提示"}<ChevronDown size={13} className={showHint ? "is-rotated" : ""}/></button>{showHint&&<div className="st-hint-text">{data.hint}</div>}{reply&&<div className="st-local-reply"><span>学习引导</span><p>{reply}</p></div>}<div className="st-tutor-spacer"/><div className="st-tutor-divider"/><div className="st-tutor-footer-note"><ShieldCheck size={13}/>先思考，再让证据说话。</div></div><form className="st-chat-form" onSubmit={e=>{e.preventDefault();sendMessage();}}><input aria-label="向学习伙伴提问" value={message} onChange={e=>setMessage(e.target.value)} placeholder="写下你的想法或疑问…"/><button type="submit" aria-label="发送提问" disabled={!message.trim()}><ArrowUpRight size={17}/></button></form><div className="st-ai-label">围绕实验，继续探索</div></aside>
          </div>}

          {view === "lab" && subject === "mechanics" && !INTEGRATED_MECHANICS && (
            <div className="st-mech-cta">
              <div><strong>当前为原型预览</strong><span>完整求解器 · 自由搭建沙盒 · POE 教学闭环在正式版</span></div>
              <a href="/mechanics" className="st-primary-button">进入完整力学实验台<ArrowUpRight size={15}/></a>
            </div>
          )}

          {view === "overview" && <div className="st-overview"><div className="st-overview-banner"><div><span className="st-section-kicker">YOUR NEXT DISCOVERY</span><h2>从一个问题开始，<br/>让理解多一点可能。</h2><p>预测、观察、解释。用自己的节奏，走进科学。</p><button className="st-primary-button" onClick={()=>openLesson(subject)}>继续我的探索<ArrowRight size={16}/></button></div><div className="st-banner-orbits"><Atom size={160} strokeWidth={.65}/><span className="st-orbit-label one"><Zap size={14}/>电路与能量</span><span className="st-orbit-label two"><Beaker size={14}/>物质与变化</span><span className="st-orbit-label three"><Compass size={14}/>力与运动</span></div></div><div className="st-section-heading"><div><span className="st-section-kicker">EXPLORE THE LABS</span><h2>挑一个问题，亲手试试</h2></div><span>3 个学科 · 同一种探索方式</span></div><div className="st-lesson-grid">{lessons.map(lesson=><button className={`st-lesson-card ${lesson.subject}`} key={lesson.subject} onClick={()=>openLesson(lesson.subject)}><div className="st-lesson-art"><ExperimentScene subject={lesson.subject} compact value={subjects[lesson.subject].initial}/><span>{isPreview(lesson.subject) ? "实验探索" : "推荐探索"}</span></div><div className="st-lesson-info"><div><span>{subjects[lesson.subject].name} / {lesson.level}</span><ArrowUpRight size={17}/></div><h3>{lesson.title}</h3><p>{lesson.subtitle}</p><footer><Clock3 size={13}/>{lesson.time}<span>{subjects[lesson.subject].product}</span></footer></div></button>)}</div></div>}

          {view === "path" && <div className="st-path-layout"><div className="st-path-card"><span className="st-section-kicker">LEARNING JOURNEY / 学习路径</span><h2>电流与电路</h2><p>把零散的观察，连成完整的理解。</p>{["认识电路与元件", "探索串联与并联", "理解并联电路的电流规律", "用电功率解释灯泡亮度", "迁移挑战：设计一盏阅读灯"].map((title,i)=><button className={`st-path-step ${i===2 ? "is-current" : ""}`} key={title} onClick={()=>{openLesson("electricity");if(i!==2)setToast("已打开并联电路学习活动");}}><span>{i<2 ? <Check size={18}/> : `0${i+1}`}</span><div><small>{i<2 ? "前置知识" : i===2 ? "当前探索" : "后续活动"}</small><h3>{title}</h3></div><ArrowUpRight size={18}/></button>)}</div><div className="st-path-note"><Route size={34}/><h3>学习不是一条直线</h3><p>随时回到之前的观察，把每个“为什么”连接起来。</p><button className="st-secondary-button" onClick={()=>navigate("overview")}>浏览学习空间<ArrowRight size={14}/></button></div></div>}

          {view === "records" && <div className="st-records-card"><div className="st-section-heading"><div><h2>我的探索记录</h2><p>保存在本机的实验条件、预测与观察</p></div><span className="st-count-pill">{records.length} 条记录</span></div>{records.length===0 ? <div className="st-empty-state"><span><NotebookPen size={32}/></span><h3>你的第一个发现，值得被记录</h3><p>在实验中提交预测或保存快照，它们就会出现在这里。</p><button className="st-primary-button" onClick={()=>navigate("lab")}>去做一次实验<ArrowRight size={15}/></button></div> : <div className="st-record-list">{records.map((record,i)=>{const Icon=subjectIcons[record.subject];return <button key={`${record.name}-${i}`} title={record.mechanics ? "恢复该实验的模型和参数，从初态重新实验" : "查看记录所属学科"} onClick={()=>openRecord(record)}><span className={`st-tab-icon ${record.subject}`}><Icon size={20}/></span><div><h3>{record.name}</h3><p>{record.detail}</p>{record.mechanics && <small>恢复实验条件 →</small>}</div><small>{record.createdAt ? new Date(record.createdAt).toLocaleString() : record.time}</small><ArrowUpRight size={16}/></button>;})}</div>}</div>}

          {view === "teacher" && <div className="st-teacher-view"><div className="st-teacher-stats">{[{label:"当前学习活动",value:activities.length.toString().padStart(2,"0"),note:"活动库",icon:BookOpen},{label:"参与探索",value:"36",note:"班级人数",icon:Users},{label:"活动完成率",value:"78%",note:"课堂样例数据",icon:ChartNoAxesCombined},{label:"需要关注",value:"05",note:"待进一步理解概念",icon:MessageCircle}].map(({label,value,note,icon:Icon})=><div key={label}><div><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><small>{note}</small></div>)}</div><div className="st-teacher-columns"><section className="st-activities-card"><div className="st-section-heading"><h2>学习活动</h2><button onClick={()=>setModal("activity")}>新建活动<Plus size={14}/></button></div><div className="st-table-wrap"><table><thead><tr><th>活动名称</th><th>学科</th><th>状态</th><th>操作</th></tr></thead><tbody>{activities.map((name,i)=><tr key={`${name}-${i}`}><td><span className="st-table-course-icon"><Zap size={17}/></span><strong>{name}</strong><small>{i===0 ? "预测 → 观察 → 解释" : "课堂探索活动"}</small></td><td>电学</td><td><span className={`st-status-pill ${name==="并联电路：一次支路探索" ? "is-live" : ""}`}>{name==="并联电路：一次支路探索" ? "进行中" : "草稿"}</span></td><td><button className="st-icon-button" aria-label={`预览${name}`} onClick={()=>openLesson("electricity")}><ArrowUpRight size={17}/></button></td></tr>)}</tbody></table></div></section><section className="st-class-insights"><div className="st-section-heading"><h2>学生如何预测</h2><span>预测分布</span></div><p>断开支路开关，另一盏灯会怎样？</p>{[18,12,62,8].map((v,i)=><div className={`st-result-bar ${i===2 ? "is-correct" : ""}`} key={i}><span>{["A 变亮","B 变暗","C 保持不变","D 熄灭"][i]}</span><div><i style={{width:`${v}%`}}/></div><strong>{v}%</strong></div>)}<div className="st-insight-note"><Lightbulb size={16}/><span>可安排一次支路对比，帮助学生区分“总电流”与“支路电流”。</span></div></section></div><section className="st-framework-card"><span className="st-feature-icon"><Network size={25}/></span><div><span className="st-section-kicker">ONE PLATFORM, SHARED EXPERIENCE</span><h2>共用学习框架，保留学科特色</h2><p>统一题目输入、学习活动与探索记录，逐步接入电学、力学与化学工作室。</p></div><button className="st-secondary-button" onClick={()=>setModal("framework")}>查看共用框架<ArrowUpRight size={15}/></button></section></div>}

          <footer className="st-page-footer"><span><span className="st-footer-brand">智慧教材</span>让好奇有方向，让探索有依据。</span><span>探索 · 发现 · 理解<span className="st-footer-dot"/>Science, discovered.</span></footer>
        </main>
      </div>

      {toast && <div className={`st-toast${integratedMechanics ? " st-toast-mechanics" : ""}`} role="status"><Check size={16}/>{toast}</div>}
      {modal && <div className="st-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><div className={`st-modal ${modal==="framework" ? "st-modal-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="st-modal-title" ref={modalRef} tabIndex={-1}><button className="st-modal-close st-icon-button" aria-label="关闭对话框" onClick={()=>setModal(null)}><X size={20}/></button>
        {modal==="search" && <><span className="st-section-kicker">FIND YOUR NEXT QUESTION</span><h2 id="st-modal-title">从一个科学问题开始</h2><div className="st-modal-search"><Search size={19}/><input autoFocus aria-label="搜索实验" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索学科、实验或知识点"/></div><div className="st-search-results">{lessons.filter(x=>(x.title+subjects[x.subject].name+subjects[x.subject].product+x.subtitle).toLowerCase().includes(query.toLowerCase())).map(x=><button key={x.subject} onClick={()=>openLesson(x.subject)}><span className={`st-tab-icon ${x.subject}`}>{(() => {const Icon=subjectIcons[x.subject];return <Icon size={19}/>;})()}</span><div><h3>{x.title}</h3><p>{subjects[x.subject].product} · {x.level}</p></div><ArrowUpRight size={17}/></button>)}{lessons.filter(x=>(x.title+subjects[x.subject].name+subjects[x.subject].product+x.subtitle).toLowerCase().includes(query.toLowerCase())).length===0&&<p className="st-no-results">没有找到这个问题，试试“电路”“力学”或“沉淀”。</p>}</div></>}
        {modal==="upload" && <><span className="st-section-kicker">A QUESTION IS A GOOD START</span><h2 id="st-modal-title">让一道题，成为一次探索</h2><p className="st-modal-description">从题目图片开始，或选择下面的电学例题。</p><input ref={uploadRef} type="file" accept="image/*" hidden onChange={e=>setUploadName(e.target.files?.[0]?.name ?? "")}/><button className="st-upload-area" onClick={()=>uploadRef.current?.click()}><span><Upload size={26}/></span><strong>{uploadName || "选择一张题目图片"}</strong><p>{uploadName ? "已选择图片" : "支持 JPG、PNG 等图片格式"}</p></button><div className="st-sample-question"><span>精选例题</span><p>如图，两个相同的小灯泡并联接入电路。断开其中一条支路，另一盏灯的亮度会如何变化？</p></div><button className="st-primary-button st-full-width" onClick={()=>{openLesson("electricity");setToast("已载入并联电路精选例题，未调用 OCR 服务");}}>用这个例题开始<ArrowRight size={15}/></button></>}
        {modal==="activity" && <><span className="st-section-kicker">DESIGN A LEARNING EXPERIENCE</span><h2 id="st-modal-title">创建学习活动</h2><p className="st-modal-description">为学生设定一个值得探索的问题。</p><form onSubmit={e=>{e.preventDefault();if(!activityName.trim())return;setActivities(old=>[activityName.trim(),...old]);setActivityName("");setModal(null);setToast("活动草稿已加入列表");}}><label className="st-form-label">活动名称<input value={activityName} onChange={e=>setActivityName(e.target.value)} required placeholder="例如：支路改变，灯泡会怎样？"/></label><label className="st-form-label">学科工作室<select defaultValue="electricity"><option value="electricity">电学 · CircuTutor</option></select></label><div className="st-activity-flow"><span>提出预测</span><ArrowRight size={13}/><span>实验探索</span><ArrowRight size={13}/><span>解释反馈</span></div><button type="submit" className="st-primary-button st-full-width">保存活动草稿<Check size={15}/></button></form></>}
        {modal==="framework" && <><span className="st-section-kicker">SHARED LEARNING INFRASTRUCTURE</span><h2 id="st-modal-title">同一套框架，连接三个科学工作室</h2><p className="st-modal-description">先以 CircuTutor 完成完整学习流程，力学和化学沿用公共界面与活动结构。</p><div className="st-framework-flow"><div><Upload size={21}/><strong>统一输入</strong><span>题目图片 · 文本 · 学习目标</span></div><ArrowRight size={17}/><div><Route size={21}/><strong>学习活动</strong><span>预测 · 探索 · 解释</span></div><ArrowRight size={17}/><div><NotebookPen size={21}/><strong>记录与反馈</strong><span>观察证据 · 学习档案</span></div></div><div className="st-framework-subjects">{(Object.keys(subjects) as Subject[]).map(key=>{const Icon=subjectIcons[key];return <button key={key} onClick={()=>openLesson(key)}><span className={`st-tab-icon ${key}`}><Icon size={22}/></span><strong>{subjects[key].product}</strong><span>{key==="electricity" ? "电路探索与教学引导" : key==="mechanics" ? "受力分析与二维实验" : "反应观察与科学核验"}</span><small>{key==="electricity" ? "电路与电流" : "共用框架下的实验探索"}</small></button>;})}</div><div className="st-framework-foundation"><Layers3 size={17}/><span>公共界面 · 活动管理 · 题目输入 · 学习记录</span><span>Next.js / TypeScript</span></div><p className="st-modal-footnote">围绕共同的学习流程，连接不同学科的探索方式。</p></>}
        {modal==="help" && <><span className="st-section-kicker">A SMALL GUIDE TO EXPLORATION</span><h2 id="st-modal-title">花一分钟，认识这个工作台</h2><div className="st-help-list">{[{n:"01",title:"先做一个预测",text:"在右侧选择你的判断，再提交预测。"},{n:"02",title:"改变条件，亲手探索",text:"切换电路开关、调整参数，观察示意状态。"},{n:"03",title:"用证据解释发现",text:"记录观察，查看学习目标，整理你的理解。"}].map(x=><div key={x.n}><span>{x.n}</span><div><h3>{x.title}</h3><p>{x.text}</p></div></div>)}</div><p className="st-modal-footnote">在预测、探索与解释中，逐步建立自己的理解。</p><button className="st-primary-button st-full-width" onClick={()=>setModal(null)}>开始探索<ArrowRight size={15}/></button></>}
      </div></div>}
    </div>
  );
}
