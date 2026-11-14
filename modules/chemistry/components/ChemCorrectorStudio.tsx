"use client";

/* eslint-disable @next/next/no-img-element -- Keep local research frames at their original fidelity without image transformation. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen,
  Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, CircleHelp,
  Clock3, Eye, FlaskConical, Focus, GitCompareArrows, Lightbulb, Maximize2,
  NotebookPen, Plus, RotateCcw, ScanLine, ShieldCheck, Sparkles, X,
} from "lucide-react";
import { evidenceDimensions, freshDraft, learningSteps, originalFrames, predictionOptions, referenceFrames, type DimensionId, type LearningDraft, type Observation } from "../domain/observations";
import "../styles/chemistry.css";

const DRAFT_KEY = "intelligent-tutor:chemcorrector-learning:v1";
const stepIcons = [Eye, ScanLine, GitCompareArrows, BookOpen];
const insightPrompts = [
  "先描述你确实看见的现象，再决定它是否符合化学规律。",
  "“有点奇怪”是一个起点。试着补上位置、画面和具体变化。",
  "修正参考也需要审视。哪些现象有证据，哪些仍需连续影像？",
  "让结论、画面证据和化学原理连成一条完整的解释。",
];

function isDraft(value: unknown): value is LearningDraft {
  if (!value || typeof value !== "object") return false;
  const d = value as Partial<LearningDraft>;
  return Number.isInteger(d.step) && Number(d.step) >= 0 && Number(d.step) <= 3
    && Number.isInteger(d.frame) && Number(d.frame) >= 0 && Number(d.frame) <= 3
    && (d.prediction === null || (Number.isInteger(d.prediction) && Number(d.prediction) >= 0 && Number(d.prediction) <= 2))
    && ["observation", "claim", "evidence", "reasoning"].every((key) => typeof d[key as keyof LearningDraft] === "string")
    && (d.transfer === null || (Number.isInteger(d.transfer) && Number(d.transfer) >= 0 && Number(d.transfer) <= 2))
    && typeof d.transferChecked === "boolean"
    && Array.isArray(d.annotations) && d.annotations.length <= 30
    && d.annotations.every((a) => typeof a.id === "string" && Number.isInteger(a.frame) && a.frame >= 0 && a.frame <= 3
      && typeof a.note === "string" && evidenceDimensions.some((item) => item.id === a.dimension));
}

export default function ChemCorrectorStudio({ onSave, storageKey = DRAFT_KEY, practice }: { onSave: (detail: string) => void; storageKey?: string; practice?: ReactNode }) {
  const [draft, setDraft] = useState<LearningDraft>(freshDraft);
  const [loaded, setLoaded] = useState(false);
  const [dimension, setDimension] = useState<DimensionId>("appearance");
  const [annotationText, setAnnotationText] = useState("");
  const [expandedRule, setExpandedRule] = useState<DimensionId>("appearance");
  const [showEvidence, setShowEvidence] = useState(false);
  const [showGoals, setShowGoals] = useState(false);
  const [lightbox, setLightbox] = useState<"original" | "reference" | null>(null);
  const [hintOpen, setHintOpen] = useState(false);
  const [guideInput, setGuideInput] = useState("");
  const [guideReply, setGuideReply] = useState("");
  const [notice, setNotice] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const workbenchRef = useRef<HTMLDivElement>(null);
  const { step, frame } = draft;
  const comparing = step >= 2;

  useEffect(() => {
    const hydration = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (isDraft(parsed)) setDraft(parsed);
        }
      } catch { /* A restricted browser can still use the in-memory workspace. */ }
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(hydration);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify(draft)); } catch { /* Local persistence is optional. */ }
  }, [draft, loaded, storageKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!lightbox && !showGoals && !resetRequested) return;
    const before = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setLightbox(null); setShowGoals(false); setResetRequested(false); }
      if (event.key === "Tab" && dialogRef.current) {
        const nodes = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]'));
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); before?.focus(); };
  }, [lightbox, showGoals, resetRequested]);

  function update(patch: Partial<LearningDraft>) { setDraft((old) => ({ ...old, ...patch })); }
  function goTo(next: number) {
    if (next >= 2 && draft.annotations.length === 0) {
      setNotice("先记录一条自己的观察，再打开对照材料。");
      return;
    }
    update({ step: next });
    setHintOpen(false);
    setGuideReply("");
  }
  function addAnnotation() {
    if (!annotationText.trim()) { setNotice("请写下你在这一帧里看到了什么。"); return; }
    if (draft.annotations.length >= 30) { setNotice("已记录 30 条观察，可以先整理已有证据。"); return; }
    const annotation: Observation = { id: crypto.randomUUID(), frame, dimension, note: annotationText.trim() };
    setDraft((old) => ({ ...old, annotations: [...old.annotations, annotation] }));
    setAnnotationText("");
    setNotice("观察已加入证据本。");
  }
  function saveLearning() {
    const detail = draft.claim.trim()
      ? `我的结论：${draft.claim.trim()} · ${draft.annotations.length} 条观察证据`
      : `已完成${learningSteps[step].title} · ${draft.annotations.length} 条观察证据`;
    onSave(detail);
    setNotice("已加入探索记录，学习草稿保存在此浏览器。");
  }
  function downloadWorksheet() {
    const content = [
      "智慧教材 | ChemCorrector 观察学习单", "课题：蓝色沉淀的形成与辨析",
      "反应：CuSO4 + 2NaOH → Cu(OH)2↓ + Na2SO4", "",
      "一、初步判断", draft.prediction === null ? "尚未选择" : predictionOptions[draft.prediction],
      draft.observation || "尚未记录初步观察", "", "二、独立观察与疑点",
      ...draft.annotations.map((a, i) => `${i + 1}. 关键帧 0${a.frame + 1} | ${evidenceDimensions.find((d) => d.id === a.dimension)?.name}\n${a.note}`),
      "", "三、我的解释", `结论：${draft.claim || "待补充"}`, `证据：${draft.evidence || "待补充"}`, `推理：${draft.reasoning || "待补充"}`,
      "", "四、后续学习", practice ? "知识点练习与作答记录可在练习卡片中单独导出。" : draft.transferChecked ? (draft.transfer === 1 ? "能够区分通用事件规律与反应特定属性。" : "已作答，需继续复习反应特定属性。") : "尚未提交",
    ].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + content], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "ChemCorrector_观察学习单.txt"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("学习单已下载。");
  }
  function askGuide() {
    const question = guideInput.trim();
    if (!question) return;
    const reply = /颜色|蓝色|固体|沉淀/.test(question)
      ? "试着区分“蓝色”与“新固体”：CuSO₄ 溶液本身也有蓝色。你能在图片里指出絮状、云团状固体的边界吗？"
      : /顺序|接触|先后|时间/.test(question)
        ? "先找到试剂首次接触的画面，再找新固体首次出现的画面。若材料缺少接触前的影像，请把“证据不足”写进判断。"
        : /修改|修正|正确|模型/.test(question)
          ? "修正参考也需要核验。逐项看事件顺序、起源位置、现象属性与反应进程，不要因为它叫“修正”就直接接受。"
          : insightPrompts[step];
    setGuideReply(reply); setGuideInput("");
  }
  const currentDimension = evidenceDimensions.find((item) => item.id === expandedRule)!;
  const complete = !!(draft.claim.trim() && draft.evidence.trim() && draft.reasoning.trim());

  function imagePanel(kind: "original" | "reference") {
    const isReference = kind === "reference";
    const selectedFrame = (isReference ? referenceFrames : originalFrames)[frame];
    return <div className={`cc-image-panel ${isReference ? "is-reference" : ""}`}>
      <div className="cc-image-label"><span className={isReference ? "cc-dot reference" : "cc-dot"} />{isReference ? "修正参考" : "原始生成"}<small>{isReference ? "反应现象" : "独立核验"}</small></div>
      <div className="cc-photo-area">
        {/* Native images preserve the original research assets without an external image service. */}
        <img src={selectedFrame.src} alt={selectedFrame.alt} className={isReference ? "cc-photo cc-reference-photo" : "cc-photo"} />
        {showEvidence && <div className={`cc-roi ${isReference ? "is-reference" : ""}`}><span>{isReference ? "观察絮状形态" : "核对固体证据"}</span></div>}
        <button className="cc-image-expand" aria-label={isReference ? "放大修正参考图片" : "放大原始生成图片"} onClick={() => setLightbox(kind)}><Maximize2 size={15} /></button>
        <span className="cc-frame-stamp">FRAME 0{frame + 1}</span>
      </div>
      {comparing && <p className="cc-image-caption">{isReference ? "寻找蓝色絮状固体及其局部扩展。" : "将视觉变化与真正的反应证据区分开。"}</p>}
    </div>;
  }

  return <section className="cc-studio" aria-label="ChemCorrector 化学学习工作室">
    <div className="cc-learning-meta">
      <span><FlaskConical size={14} />沉淀反应<span className="cc-meta-divider" />观察与科学论证</span>
      <div><span><Clock3 size={13} />约 15 分钟</span><button onClick={() => setShowGoals(true)}><CircleHelp size={14} />学习目标</button><button onClick={() => setResetRequested(true)}><RotateCcw size={13} />重新探索</button></div>
    </div>

    <nav className="cc-steps" aria-label="化学学习阶段">
      {learningSteps.map((item, index) => { const Icon = stepIcons[index]; return <button key={item.title} className={`cc-step ${step === index ? "is-active" : ""} ${step > index ? "is-complete" : ""}`} onClick={() => goTo(index)} aria-current={step === index ? "step" : undefined}>
        <span className="cc-step-number">{step > index ? <Check size={17} /> : <Icon size={17} />}</span><span><strong><small>0{index + 1}</small>{item.title}</strong><em>{item.subtitle}</em></span>{index < 3 && <ChevronRight size={16} className="cc-step-chevron" />}
      </button>; })}
    </nav>

    <div className="cc-layout">
      <div className="cc-work-column" ref={workbenchRef}>
        <div className="cc-reaction-bar"><span className="cc-reaction-icon"><FlaskConical size={20} /></span><div><span>本次反应</span><p>CuSO<sub>4</sub> + 2NaOH <span className="cc-equation-arrow">→</span> Cu(OH)<sub>2</sub><span className="cc-precipitate-arrow">↓</span> + Na<sub>2</sub>SO<sub>4</sub></p></div><span className="cc-reaction-tag">生成新物质的证据</span></div>

        <section className="cc-media-card" aria-labelledby="cc-media-title">
          <div className="cc-card-toolbar"><div><span className="cc-panel-icon"><Eye size={17} /></span><h2 id="cc-media-title">{comparing ? "让两份材料，互相印证" : "先观察，再作判断"}</h2></div><span className="cc-material-tag">{comparing ? "对照观察" : "独立观察"}</span></div>
          <div className={`cc-image-grid ${comparing ? "is-comparing" : ""}`}>{imagePanel("original")}{comparing && imagePanel("reference")}{!comparing && <div className="cc-image-margin"><span>LOOK CLOSER</span><p>画面里的变化，<br />都有化学依据吗？</p><div /><small>把观察与判断<br />分开记录。</small></div>}</div>
          <div className="cc-frame-toolbar"><div><span className="cc-small-label">观察位置</span><strong>关键帧 0{frame + 1}<small>/ 04</small></strong></div><div className="cc-frame-controls"><button aria-label="上一张关键帧" disabled={frame === 0} onClick={() => update({ frame: frame - 1 })}><ChevronLeft size={17} /></button><span>{frame + 1} / 4</span><button aria-label="下一张关键帧" disabled={frame === 3} onClick={() => update({ frame: frame + 1 })}><ChevronRight size={17} /></button></div><button className={`cc-text-button ${showEvidence ? "is-on" : ""}`} aria-pressed={showEvidence} onClick={() => setShowEvidence(!showEvidence)}><Focus size={15} />{showEvidence ? "隐藏观察区域" : "显示观察区域"}</button></div>
          <div className="cc-filmstrip" aria-label="反应关键帧">{originalFrames.map((item, index) => <button key={item.src} aria-label={`查看关键帧 ${index + 1}`} aria-pressed={frame === index} className={frame === index ? "is-active" : ""} onClick={() => update({ frame: index })}><span className="cc-thumb"><img src={comparing ? referenceFrames[index].src : item.src} alt="" /><i>0{index + 1}</i></span><span>{comparing ? referenceFrames[index].label : item.label}</span><em /></button>)}</div>
          <div className="cc-media-footer"><ShieldCheck size={13} /><span>{comparing ? "判断修正是否合理，也要判断现有证据是否充分。" : "在打开对照材料前，先保留你的独立观察。"}</span><span>CuSO₄ × NaOH</span></div>
        </section>

        {step === 0 && <section className="cc-notebook-card"><div className="cc-section-title"><span><NotebookPen size={17} /><h2>我的第一眼观察</h2></span><small>先描述，不急着下结论</small></div><label className="cc-sr-only" htmlFor="cc-first-observation">初步观察笔记</label><textarea id="cc-first-observation" value={draft.observation} onChange={(event) => update({ observation: event.target.value })} placeholder="例如：我看到了蓝色液体，但还不确定是否出现了新的固体……" /><div className="cc-notebook-bottom"><span><span className="cc-pencil-dot" />你的观察会成为后续解释的起点</span><button className="cc-text-button" onClick={() => { if (!draft.observation.trim()) { setNotice("先写下一句你观察到的现象。"); return; } goTo(1); }}>记录疑点<ArrowRight size={14} /></button></div></section>}

        {step === 1 && <section className="cc-notebook-card cc-annotation-card"><div className="cc-section-title"><span><ScanLine size={17} /><h2>把疑点，落在具体证据上</h2></span><small>关键帧 0{frame + 1}</small></div><div className="cc-dimension-pills" aria-label="疑点类别">{evidenceDimensions.map((item) => <button key={item.id} aria-pressed={dimension === item.id} className={dimension === item.id ? "is-active" : ""} onClick={() => setDimension(item.id)}>{item.name}</button>)}</div><label htmlFor="cc-annotation">你在这一帧看到了什么？为什么值得核验？</label><textarea id="cc-annotation" value={annotationText} onChange={(event) => setAnnotationText(event.target.value)} placeholder="写出可见现象，再说明你仍需要什么证据。也可以记录“这部分暂时无法判断”。" /><div className="cc-notebook-bottom"><span>没有看见，也可能是一条重要线索。</span><button className="cc-button cc-button-small" disabled={!annotationText.trim()} onClick={addAnnotation}><Plus size={14} />加入证据本</button></div>{draft.annotations.length > 0 && <div className="cc-evidence-list">{draft.annotations.map((item, index) => <div key={item.id}><span className="cc-evidence-number">{String(index + 1).padStart(2, "0")}</span><div><small>关键帧 0{item.frame + 1} · {evidenceDimensions.find((d) => d.id === item.dimension)?.name}</small><p>{item.note}</p></div><button aria-label={`删除第 ${index + 1} 条观察`} onClick={() => update({ annotations: draft.annotations.filter((a) => a.id !== item.id) })}><X size={14} /></button></div>)}</div>}</section>}

        {step === 2 && <section className="cc-notebook-card"><div className="cc-section-title"><span><GitCompareArrows size={17} /><h2>每一处变化，都需要一个理由</h2></span><small>四个核验维度</small></div><div className="cc-rule-tabs">{evidenceDimensions.map((item) => <button key={item.id} aria-pressed={expandedRule === item.id} className={expandedRule === item.id ? "is-active" : ""} onClick={() => { setExpandedRule(item.id); setShowEvidence(item.id === "origin" || item.id === "appearance"); }}>{item.name}</button>)}</div><div className="cc-rule-content"><span><ShieldCheck size={18} /></span><div><h3>{currentDimension.question}</h3><p>{currentDimension.rule}</p><small>{currentDimension.reference}</small></div></div><div className="cc-own-evidence"><NotebookPen size={14} /><span>回看自己的记录</span><p>{draft.annotations.at(-1)?.note}</p></div></section>}

        {step === 3 && <section className="cc-notebook-card cc-explanation-card"><div className="cc-section-title"><span><NotebookPen size={17} /><h2>把看见的，变成说得清的</h2></span><small>结论 · 证据 · 推理</small></div>{([{ key: "claim", number: "01", title: "我的结论", helper: "哪些变化合理，哪些还不能确定？", placeholder: "我认为，仅凭画面变蓝不能证明形成了沉淀……" }, { key: "evidence", number: "02", title: "我的证据", helper: "指出具体画面，而不是重复答案。", placeholder: "在原始材料第……帧中，我看到……；参考图中则出现了……" }, { key: "reasoning", number: "03", title: "我的解释", helper: "用化学知识，把现象与结论连接起来。", placeholder: "因为 Cu²⁺ 与 OH⁻ 接触后会形成难溶的 Cu(OH)₂，所以……" }] as const).map((item) => <label className="cc-cer-field" key={item.key}><span><i>{item.number}</i><strong>{item.title}</strong><small>{item.helper}</small></span><textarea value={draft[item.key]} onChange={(event) => update({ [item.key]: event.target.value })} placeholder={item.placeholder} /></label>)}<div className="cc-notebook-bottom"><span>{complete ? <><CheckCheck size={15} />你已经写下了一条完整的解释。</> : "让每一个判断，都有证据与理由。"}</span><button className="cc-button cc-button-small" onClick={saveLearning} disabled={!complete}>保存我的解释<Check size={14} /></button></div></section>}

        {step === 3 && practice}
        <div className="cc-next-row"><button className="cc-back-button" disabled={step === 0} onClick={() => goTo(step - 1)}><ArrowLeft size={15} />上一步</button><span>{step === 0 ? "保留第一印象，再检验它。" : step === 1 ? `已收集 ${draft.annotations.length} 条独立观察` : step === 2 ? "修正不是终点，解释才让理解发生。" : "从这次反应，走向下一个问题。"}</span>{step < 3 ? <button className="cc-button" onClick={() => goTo(step + 1)} disabled={step === 1 && draft.annotations.length === 0}>{["开始记录疑点", "打开修正对照", "整理我的解释"][step]}<ArrowRight size={15} /></button> : <button className="cc-button" onClick={downloadWorksheet}><ArrowDownToLine size={15} />下载学习单</button>}</div>
      </div>

      <aside className="cc-guide">
        <div className="cc-guide-heading"><span><Sparkles size={17} /></span><div><strong>学习引导</strong><small>陪你从现象走向解释</small></div><span className="cc-guide-dot" /></div>
        <div className="cc-guide-content"><div className="cc-guide-identity"><span>CHEMCORRECTOR</span><small>0{step + 1} / 04</small></div><div className="cc-guide-greeting">{insightPrompts[step]}</div>
          {step === 0 && <><div className="cc-mini-kicker">先想一想</div><h2>看见蓝色，就能确定<br />生成了沉淀吗？</h2><div className="cc-choices">{predictionOptions.map((option, index) => <button key={option} aria-pressed={draft.prediction === index} className={draft.prediction === index ? "is-selected" : ""} onClick={() => update({ prediction: index })}><span>{String.fromCharCode(65 + index)}</span><strong>{option}</strong><i>{draft.prediction === index && <Check size={11} />}</i></button>)}</div>{draft.prediction !== null && <p className="cc-choice-note"><Check size={13} />判断已记下，带着它继续观察。</p>}</>}
          {step === 1 && <><div className="cc-mini-kicker">让观察更具体</div><h2>哪一处，值得<br />再看仔细一点？</h2><div className="cc-observation-questions">{evidenceDimensions.map((item, index) => <button key={item.id} onClick={() => { setDimension(item.id); setShowEvidence(true); }}><span>0{index + 1}</span><div><strong>{item.name}</strong><small>{item.question}</small></div><ArrowUpRight size={14} /></button>)}</div><div className="cc-guide-evidence-count"><NotebookPen size={18} /><strong>{draft.annotations.length}</strong><span>条独立观察<br /><small>先留下判断，再看对照</small></span></div></>}
          {step === 2 && <><div className="cc-mini-kicker">用化学知识核验</div><h2>修正参考，<br />也值得追问。</h2><p className="cc-guide-paragraph">先比较现象，再比较理由。不是每一个视觉差异，都是必须修正的科学错误。</p><div className="cc-ion-equation">Cu²⁺ + 2OH⁻<ArrowRight size={17} /><strong>Cu(OH)₂↓</strong></div><div className="cc-principle"><span>这次要抓住的概念</span><strong>颜色 ≠ 新物质的充分证据</strong><p>沉淀的形态、出现位置与事件顺序，需要一起观察。</p></div></>}
          {step === 3 && !practice && <><div className="cc-mini-kicker">换一个反应，试试理解</div><h2>哪些规律，<br />可以带到下一题？</h2><div className="cc-transfer-reaction">AgNO₃ + NaCl<br /><span>→ AgCl↓ + NaNO₃</span></div><p className="cc-transfer-question">把本课经验用于这个反应，哪种判断更合理？</p><div className="cc-choices">{["也应该出现蓝色沉淀", "接触先于反应，但要重新核对产物颜色", "所有反应的画面变化都相同"].map((option, index) => <button key={option} disabled={draft.transferChecked} aria-pressed={draft.transfer === index} className={`${draft.transfer === index ? "is-selected" : ""} ${draft.transferChecked && index === 1 ? "is-correct" : ""}`} onClick={() => update({ transfer: index })}><span>{String.fromCharCode(65 + index)}</span><strong>{option}</strong><i>{draft.transfer === index && <Check size={11} />}</i></button>)}</div><button className="cc-transfer-submit" disabled={draft.transfer === null} onClick={() => update({ transferChecked: !draft.transferChecked, ...(draft.transferChecked ? { transfer: null } : {}) })}>{draft.transferChecked ? "再想一次" : "检验我的理解"}<ArrowRight size={14} /></button>{draft.transferChecked && <div className="cc-transfer-feedback"><strong>{draft.transfer === 1 ? "你抓住了可以迁移的规律。" : "把通用规律与产物属性分开。"}</strong><p>接触与混合是前提；AgCl 是白色沉淀，不能照搬 Cu(OH)₂ 的蓝色。</p></div>}</>}
          {step === 3 && practice && <><div className="cc-mini-kicker">把理解用于下一个问题</div><h2>让每次作答，<br/>都帮助下一次学习。</h2><p className="cc-guide-paragraph">先用自己的话完成解释，再试试左侧的知识点练习。题目会结合本课内容与已有作答，调整关注的知识点。</p><div className="cc-principle"><span>这次值得保留的习惯</span><strong>先判断，再找证据，最后解释。</strong><p>答错、使用提示或重新作答，都可以成为继续理解的起点。</p></div></>}
          <button className="cc-hint-toggle" aria-expanded={hintOpen} onClick={() => setHintOpen(!hintOpen)}><Lightbulb size={15} />给我一个观察方向<ChevronDown size={14} className={hintOpen ? "is-open" : ""} /></button>{hintOpen && <div className="cc-hint">{step < 2 ? "把“我看到了什么”和“我认为它意味着什么”分别写一句。若缺少前后过程，可以先记录“无法确定”。" : "先看絮状固体的形态，再用 Cu²⁺ + 2OH⁻ → Cu(OH)₂↓ 解释它。对证据不足的部分保留判断。"}</div>}
          {guideReply && <div className="cc-guide-reply" role="status"><span>观察提示</span><p>{guideReply}</p></div>}
          <div className="cc-guide-footer"><ShieldCheck size={13} />先独立思考，再让证据说话。</div>
        </div>
        <form className="cc-guide-form" onSubmit={(event) => { event.preventDefault(); askGuide(); }}><label className="cc-sr-only" htmlFor="cc-guide-question">提出化学学习疑问</label><input id="cc-guide-question" value={guideInput} onChange={(event) => setGuideInput(event.target.value)} placeholder="写下你的问题或想法…" /><button type="submit" disabled={!guideInput.trim()} aria-label="获取观察提示"><ArrowUpRight size={17} /></button></form>
        <div className="cc-guide-caption">围绕现象，继续追问</div>
      </aside>
    </div>

    <footer className="cc-bottom-strip"><span><BookOpen size={15} />本课能力</span><span>观察现象</span><i /><span>辨识科学错误</span><i /><span>基于证据解释</span><button onClick={saveLearning}><NotebookPen size={14} />保存到探索记录<ArrowUpRight size={13} /></button></footer>

    {notice && <div className="cc-notice" role="status"><CheckCheck size={17} />{notice}</div>}
    {(lightbox || showGoals || resetRequested) && <div className="cc-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) { setLightbox(null); setShowGoals(false); setResetRequested(false); } }}><div ref={dialogRef} className={`cc-dialog ${lightbox ? "cc-lightbox" : ""}`} role="dialog" aria-modal="true" aria-label={lightbox ? "反应图片大图" : resetRequested ? "重新开始本次探索" : "本课学习目标"} tabIndex={-1}><button className="cc-dialog-close" aria-label="关闭弹窗" onClick={() => { setLightbox(null); setShowGoals(false); setResetRequested(false); }}><X size={20} /></button>{lightbox ? <><img src={(lightbox === "reference" ? referenceFrames : originalFrames)[frame].src} alt={(lightbox === "reference" ? referenceFrames : originalFrames)[frame].alt} /><p>{lightbox === "reference" ? "修正参考 · 反应现象" : "原始生成 · 独立核验"} / 关键帧 0{frame + 1}</p></> : resetRequested ? <><span className="cc-dialog-kicker">A FRESH OBSERVATION</span><h2>重新看一次，<br />也许会有新的发现。</h2><p>将清空这次探索的观察和解释。知识点练习记录会继续保留。</p><div className="cc-dialog-actions"><button className="cc-back-button" onClick={() => setResetRequested(false)}>继续当前探索</button><button className="cc-button" onClick={() => { setDraft(freshDraft()); setAnnotationText(""); setGuideReply(""); setShowEvidence(false); setResetRequested(false); setNotice("已开始一次新的探索。"); }}>重新开始<RotateCcw size={15} /></button></div></> : <><span className="cc-dialog-kicker">LEARNING WITH EVIDENCE</span><h2>不仅看见反应，<br />更能判断它是否合理。</h2><p>这节课结束时，试着做到：</p><div className="cc-goal-list">{["区分画面中的可见现象与自己的推断。", "从顺序、起源、属性与进程四个维度核验材料。", "用结论、证据、推理解释一次必要的修正。", "把通用规律迁移到新反应，同时核对产物特性。"].map((text, index) => <div key={text}><span>0{index + 1}</span>{text}</div>)}</div><button className="cc-button" onClick={() => setShowGoals(false)}>带着问题，开始观察<ArrowRight size={15} /></button></>}</div></div>}
  </section>;
}
