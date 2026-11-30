"use client";

import { useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import Image from "next/image";
import type { LearningAssessment, LearningEvent, LearningEventInput } from "@/modules/workspace-contracts";
import { getCuratedPracticeQuestions, getInclineCheckQuestion, getPracticeEventMetadata, type MechanicsPracticeQuestion, type PracticeStage } from "../learning/practice-bank";
import { getInclineGuidance, normalizeInclineMisconception, type InclineMisconception } from "../domain/incline-guidance";
import { summarizeProfile, type ProfileDiagnosis } from "../learning/profile";
import "./learning-support.css";

const sections = [
  { id: "incline.prediction", title: "斜面", description: "受力分解、摩擦判据与斜面运动" },
  { id: "pulley.prediction", title: "滑轮连接体", description: "连接体受力、张力关系与系统加速度" },
  { id: "collision.prediction", title: "小车碰撞", description: "动量守恒、碰撞类型与动能变化" },
  { id: "spring.prediction", title: "弹簧振子", description: "简谐运动、能量转化与周期规律" },
] as const;
const stageNames: Record<PracticeStage, string> = { concept: "基础理解", application: "条件应用", transfer: "迁移思考" };

export type MechanicsPracticeHandle = { startInclineCheck: (misconception: InclineMisconception) => void };

function EvidenceCard({ diagnosis, level, onPractice, onExperiment }: {
  diagnosis: ProfileDiagnosis;
  level: PracticeStage;
  onPractice: () => void;
  onExperiment?: () => void;
}) {
  const focus = diagnosis.target;
  return <article className="mmlab-profile-evidence">
    <h4>{diagnosis.label} · {diagnosis.verified ? "本次复核通过" : diagnosis.repeated ? "建议巩固" : "可能需要复核"}</h4>
    <p>近期依据：{diagnosis.prediction ? "实验预测有误" : ""}{diagnosis.prediction && diagnosis.wrongCount ? "，" : ""}{diagnosis.wrongCount > 0 ? `${diagnosis.wrongCount} 道不同题答错` : ""}。</p>
    <ol>{diagnosis.history.map((entry) => <li key={entry.id}>{entry.label}{entry.prompt ? ` · ${entry.prompt}` : ""}</li>)}</ol>
    {focus && <p>{diagnosis.verified ? "最近一次相关误区之后，已独立答对一道不同的针对题。" : getInclineGuidance(focus).hint}</p>}
    <div className="mmlab-profile-actions">
      {onExperiment && <button className="mmlab-learning-button" onClick={onExperiment}>打开对照实验</button>}
      <button className="mmlab-learning-button" onClick={onPractice}>{focus ? "做 AI 变式题" : `打开${stageNames[level]}练习`}</button>
    </div>
  </article>;
}

export default function MechanicsLearningSupport({ events, assessments, parameters, onLearningEvent, controlRef, onRecommendedExperiment }: {
  events: LearningEvent[];
  assessments: LearningAssessment[];
  parameters: Record<string, number>;
  onLearningEvent: (event: LearningEventInput) => void;
  controlRef?: Ref<MechanicsPracticeHandle>;
  onRecommendedExperiment?: (misconception: InclineMisconception) => void;
}) {
  const [activeId, setActiveId] = useState("");
  const [stage, setStage] = useState<PracticeStage>("concept");
  const [questions, setQuestions] = useState<MechanicsPracticeQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<number>();
  const [hint, setHint] = useState(false);
  const [result, setResult] = useState<boolean>();
  const [started, setStarted] = useState(0);
  const [detailId, setDetailId] = useState("");
  const active = sections.find((item) => item.id === activeId);
  const requestRef = useRef<AbortController | null>(null);
  const practiceSection = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<InclineMisconception | null>(null);
  const question = questions[index];
  const practiceComplete = questions.length > 0 && index === questions.length;

  const stats = useMemo(() => sections.map((section) => ({ ...section, ...summarizeProfile(events, section.id) })), [events]);
  const total = stats.reduce((sum, item) => sum + item.distinct.length, 0);
  const independent = stats.reduce((sum, item) => sum + item.independent, 0);
  const overallPercent = total ? Math.round(independent / total * 100) : null;
  const covered = stats.filter((item) => item.started).length;
  const mastered = stats.filter((item) => item.stable).length;
  const needsPractice = stats.filter((item) => item.status === "建议巩固").length;
  const priority = stats.find((item) => item.status === "建议巩固") ?? stats.find((item) => item.diagnoses.some((diagnosis) => !diagnosis.verified)) ?? stats.find((item) => !item.stable) ?? stats[0];
  const priorityDiagnosis = priority.diagnoses.find((diagnosis) => !diagnosis.verified);
  const selectedMisconception = choice === undefined ? undefined : question?.misconceptionIds?.[choice] ?? undefined;
  const recommendedTarget = question?.knowledgeId === "incline.prediction" ? normalizeInclineMisconception(selectedMisconception) : undefined;
  const recommendedExperiment = recommendedTarget ? getInclineGuidance(recommendedTarget) : null;

  async function startInclineCheck(misconception: InclineMisconception) {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setActiveId("incline.prediction");
    setStage("concept");
    setTarget(misconception);
    setQuestions([]);
    setIndex(0);
    setLoading(true);
    setError("");
    setChoice(undefined);
    setResult(undefined);
    setHint(false);
    requestAnimationFrame(() => practiceSection.current?.scrollIntoView({ block: "start" }));
    const fallback = getInclineCheckQuestion(misconception);
    const previous = events.filter((event) => event.knowledgeId === "incline.prediction" && event.type === "answer.submitted");
    try {
      const response = await fetch("/api/mechanics/practice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: request.signal,
        body: JSON.stringify({
          knowledgeId: "incline.prediction", stage: "concept", target: misconception,
          avoid: [...new Set(previous.flatMap((event) => event.questionSnapshot ? [event.questionSnapshot.prompt] : []))].slice(-20),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.questions?.length) throw new Error("暂时没有可用的 AI 变式题");
      if (!request.signal.aborted) setQuestions(data.questions.slice(0, 1));
    } catch {
      if (request.signal.aborted) return;
      setError("暂时无法取得 AI 变式题，已为你准备同知识点的精选题。");
      const played = previous.findLast((event) => event.questionId === fallback.id || event.questionId === fallback.id + "-v2");
      setQuestions([getInclineCheckQuestion(misconception, played?.questionId === fallback.id)]);
    } finally {
      if (!request.signal.aborted) {
        setStarted(Date.now());
        setLoading(false);
      }
    }
  }
  useImperativeHandle(controlRef, () => ({ startInclineCheck: (misconception) => void startInclineCheck(misconception) }));

  async function loadQuestions(id: string, target: PracticeStage) {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setTarget(null);
    setStage(target);
    setQuestions([]);
    setIndex(0);
    setLoading(true);
    setError("");
    setChoice(undefined);
    setResult(undefined);
    setHint(false);
    let cachedQuestions: MechanicsPracticeQuestion[] = [];
    try {
      const response = await fetch("/api/mechanics/practice?knowledgeId=" + encodeURIComponent(id) + "&stage=" + target, { signal: request.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "题库读取失败");
      cachedQuestions = Array.isArray(data.questions) ? data.questions : [];
      if (!cachedQuestions.length) {
        const generated = await fetch("/api/mechanics/practice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: request.signal,
          body: JSON.stringify({ knowledgeId: id, stage: target, avoid: events.filter((event) => event.knowledgeId === id).map((event) => event.questionSnapshot?.prompt).filter(Boolean).slice(-20) }),
        });
        const generatedData = await generated.json();
        if (!generated.ok) throw new Error(generatedData.error || "AI题目暂不可用");
        cachedQuestions = Array.isArray(generatedData.questions) ? generatedData.questions : [];
      }
    } catch (cause) {
      if (request.signal.aborted) return;
      setError((cause instanceof Error ? cause.message : "AI题库不可用") + "，当前改用精选题目。");
    } finally {
      if (!request.signal.aborted) setStarted(Date.now());
    }
    if (request.signal.aborted) return;

    const prompts = new Set<string>();
    const round: MechanicsPracticeQuestion[] = [];
    const curated = getCuratedPracticeQuestions(id, target, parameters);
    for (const item of [...cachedQuestions, ...curated]) {
      const prompt = item.prompt.replace(/\s+/g, "");
      if (item.knowledgeId !== id || item.stage !== target || prompts.has(prompt)) continue;
      prompts.add(prompt);
      round.push(item);
      if (round.length >= Math.max(3, cachedQuestions.length)) break;
    }
    setQuestions(round);
    setLoading(false);
  }

  function openPractice(id: string, level: PracticeStage = "concept") {
    setActiveId(id);
    void loadQuestions(id, level);
  }

  function submit() {
    if (!active || !question || choice === undefined || result !== undefined) return;
    const correct = choice === question.answerIndex;
    setResult(correct);
    onLearningEvent({
      type: "answer.submitted",
      knowledgeId: question.knowledgeId,
      outcome: correct ? "correct" : "incorrect",
      ...getPracticeEventMetadata(question),
      questionDifficulty: question.stage,
      questionSource: question.source === "ai" || question.id.startsWith("ai-") ? "ai" : "curated",
      responseTimeMs: Math.max(0, Date.now() - started),
      practiceStage: question.stage,
      practiceTarget: target ?? undefined,
      answerIndex: choice,
      questionSnapshot: { prompt: question.prompt, options: question.options, correctAnswerIndex: question.answerIndex },
      usedHint: hint,
      misconceptionId: correct ? undefined : recommendedTarget ?? selectedMisconception,
      misconceptionLabel: correct ? undefined : question.misconceptionLabels?.[choice] ?? undefined,
    });
  }

  function nextQuestion() {
    if (!question || result === undefined) return;
    setIndex(index + 1);
    setChoice(undefined);
    setResult(undefined);
    setHint(false);
    setStarted(Date.now());
  }

  const detail = stats.find((item) => item.id === detailId);
  return <section className="mmlab-learning-support" aria-label="力学学习画像与针对性练习">
    <header><div><span>LEARNING PROFILE</span><h3>力学学习画像</h3></div><small>随预测、观察和作答实时更新</small></header>
    <div className="mmlab-profile-hero">
      <div className="mmlab-profile-avatar" aria-hidden="true"><Image src="/mechanics-student-avatar.svg" alt="" width={96} height={96} /></div>
      <div className="mmlab-profile-hero-main">
        <h2>力学学习全览</h2>
        <p>{covered ? "对照四个板块的掌握状态与难度覆盖，找到适合继续的内容。" : "从一个板块开始预测或练习，建立你的学习记录。"}</p>
      </div>
    </div>
    <div className="mmlab-profile-overview">
      <div><span>已开始学习</span><strong>{covered}/{sections.length} 板块</strong></div>
      <div><span>掌握较稳</span><strong>{mastered} 个板块</strong></div>
      <div><span>建议巩固</span><strong>{needsPractice} 个板块</strong></div>
    </div>
    <div className="mmlab-learning-stats" aria-label="四个力学板块的整体学习情况">{stats.map((item) => <article key={item.id}>
      <div className="mmlab-topic-heading"><strong>{item.title}</strong><span className="mmlab-profile-state" data-state={item.status}>{item.status}</span></div>
      <small>{item.description}</small>
      <ul className="mmlab-topic-stages" aria-label={item.title + "的分难度学习状态"}>{item.stages.map((level) => {
        const status = level.count ? level.status : "未练习";
        return <li key={level.stage}><span>{stageNames[level.stage]}</span><span className="mmlab-profile-state" data-state={status}>{status}</span></li>;
      })}</ul>
      <div className="mmlab-profile-actions">
        <button className="mmlab-practice-history-link" aria-expanded={detailId === item.id} onClick={() => setDetailId(detailId === item.id ? "" : item.id)}>{detailId === item.id ? "收起详情" : "掌握详情与建议"}</button>
        <button className="mmlab-learning-button" onClick={() => openPractice(item.id)}>开始练习</button>
      </div>
    </article>)}</div>
    <div className="mmlab-profile-priority">
      <h3>下一步 · {priority.title}{priorityDiagnosis ? ` · ${priorityDiagnosis.label}` : ` · ${stageNames[priority.nextStage]}`}</h3>
      {priorityDiagnosis ? <EvidenceCard diagnosis={priorityDiagnosis} level={priority.nextStage}
        onPractice={() => priorityDiagnosis.target ? void startInclineCheck(priorityDiagnosis.target) : openPractice(priority.id, priority.nextStage)}
        onExperiment={priorityDiagnosis.target && onRecommendedExperiment ? () => onRecommendedExperiment(priorityDiagnosis.target!) : undefined} /> :
        <button className="mmlab-learning-button" onClick={() => openPractice(priority.id, priority.nextStage)}>开始推荐练习</button>}
    </div>
    {detail && <section className="mmlab-profile-detail" aria-label={detail.title + "掌握详情"}>
      <h3>{detail.title} · 掌握详情</h3>
      <ul className="mmlab-profile-levels">{detail.stages.map((level) => <li key={level.stage}>
        <strong>{stageNames[level.stage]} · {level.status}</strong>
        <small>{level.count ? `${level.count} 道不同题，独立答对 ${level.correct} 道` : "尚未练习"}</small>
        <button className="mmlab-learning-button" onClick={() => openPractice(detail.id, level.stage)}>练习{stageNames[level.stage]}</button>
      </li>)}</ul>
      <h4>误区与进步记录</h4>
      {detail.diagnoses.length ? detail.diagnoses.slice(0, 4).map((diagnosis) => <EvidenceCard key={diagnosis.id} diagnosis={diagnosis} level={detail.nextStage}
        onPractice={() => diagnosis.target ? void startInclineCheck(diagnosis.target) : openPractice(detail.id, detail.nextStage)}
        onExperiment={diagnosis.target && onRecommendedExperiment ? () => onRecommendedExperiment(diagnosis.target!) : undefined} />) : <p>目前没有带误区标签的错误记录。</p>}
      <details><summary>最近作答</summary><ul>{detail.answers.slice(-5).reverse().map((event) => <li key={event.id}>
        {event.outcome === "correct" ? (event.usedHint ? "借助提示答对" : event.usedHint === false ? "独立答对" : "答对（提示记录缺失）") : "答错"} · {event.questionSnapshot?.prompt ?? "未保存题目快照"}
      </li>)}</ul></details>
    </section>}
    <details className="mmlab-profile-recent">
      <summary>近期做题情况</summary>
      {overallPercent === null ? <p>尚无可评分的练习记录。</p> : <>
        <p><strong>独立答对率 {overallPercent}%</strong> · {independent}/{total} 道不同题</p>
        <ul>{stats.map((item) => <li key={item.id}>
          <span>{item.title}</span><span>{item.rate === null ? "暂无练习" : `${item.rate}% · ${item.independent}/${item.distinct.length} 道`}</span>
        </li>)}</ul>
        <small>每个板块取最近最多 10 道不同题，每题按最近一次作答统计。</small>
      </>}
    </details>
    {active && <div ref={practiceSection} className="mmlab-targeted-practice">
      <div className="mmlab-practice-title"><strong>{active.title} · 针对性练习</strong><button onClick={() => { requestRef.current?.abort(); setActiveId(""); }}>收起</button></div>
      {target ? <p>检查理解 · {getInclineGuidance(target).title}</p> : <label>练习难度 <select value={stage} onChange={(event) => void loadQuestions(active.id, event.target.value as PracticeStage)}>
        <option value="concept">基础理解</option><option value="application">条件应用</option><option value="transfer">迁移思考</option>
      </select></label>}
      {loading && <p role="status">{target ? "正在查找或生成同知识点的 AI 变式题…" : "正在读取已保存题目…"}</p>}{error && <p role="status" className="mmlab-practice-feedback is-incorrect">{error}</p>}
      {question && <><p className="mmlab-practice-stage">{stageNames[question.stage]}</p><p>{question.prompt}</p>
        <small>第 {index + 1} / {questions.length} 题</small>{target && <p>{question.source === "ai" ? "AI 变式题 · 答案已复算" : "精选变式题"}</p>}
        <div className="mmlab-practice-options">{question.options.map((option, optionIndex) => <button key={question.id + optionIndex} disabled={result !== undefined} aria-pressed={choice === optionIndex} className={choice === optionIndex ? "is-selected" : ""} onClick={() => setChoice(optionIndex)}>{String.fromCharCode(65 + optionIndex)}. {option}</button>)}</div>
        {!hint && result === undefined && <button className="mmlab-practice-hint-button" onClick={() => setHint(true)}>查看提示</button>}{hint && <p className="mmlab-practice-hint">提示：{question.hint}</p>}
        {result === undefined ? <button className="mmlab-learning-button" disabled={choice === undefined || loading} onClick={submit}>提交答案</button> : <>
          <p className={"mmlab-practice-feedback " + (result ? "is-correct" : "is-incorrect")}>{result ? "回答正确。" : "再检查一步。"}{!result && question.misconceptionLabels?.[choice!] ? "可能涉及：" + question.misconceptionLabels[choice!] + "。" : ""}{question.explanation}</p>
          {result && hint && <p role="status">{target ? "已记录为借助提示答对。完成本次练习后，建议再做一道变式题，独立复核。" : "已记录为借助提示答对。建议独立完成一道同难度的新题。"}</p>}
          {!result && <div className="mmlab-profile-advice" role="status">
            <strong>{recommendedExperiment ? "下一步推荐 · " + recommendedExperiment.title : "下一步推荐 · 先复核这个判断"}</strong>
            <p>{recommendedExperiment?.hint ?? question.hint}</p>
            {recommendedTarget && recommendedExperiment && onRecommendedExperiment &&
              <button className="mmlab-learning-button" onClick={() => onRecommendedExperiment(recommendedTarget)}>{recommendedExperiment.title}</button>}
          </div>}
          <button className="mmlab-learning-button" onClick={nextQuestion}>{index + 1 < questions.length ? "下一题" : "完成本轮"}</button>
        </>}
      </>}
      {!question && !loading && (practiceComplete
        ? <div className="mmlab-learning-empty"><p>{target ? "本次检查已完成，结果已计入学习画像。" : "本轮练习已完成，可以重新练习当前难度。"}</p><button className="mmlab-learning-button" onClick={() => target ? void startInclineCheck(target) : void loadQuestions(active.id, stage)}>{target ? "再做一道变式题" : "再练一次"}</button></div>
        : <p className="mmlab-learning-empty">当前没有可用题目，请选择其他难度或稍后再试。</p>)}
    </div>}
    {assessments.length > 0 && <details className="mmlab-profile-prediction-notes"><summary>实验预测补充记录</summary>{assessments.map((item) => <p key={item.knowledgeId}>{item.summary}：{item.evidence} {item.intervention}</p>)}</details>}
  </section>;
}
