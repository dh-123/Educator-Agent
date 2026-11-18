"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowRight, Check, Lightbulb, LoaderCircle, RotateCcw, Sparkles } from "lucide-react";
import { z } from "zod";
import { knowledge, TEMPLATE_ID } from "@/modules/chemistry/domain/catalog";
import { gradingSchema, type Attempt, type Grading, type PublicQuestion } from "@/modules/chemistry/domain/contracts";
import { nextFocus, summarize } from "@/modules/chemistry/domain/learning";
import { chemistryRequest, downloadText, notebookSchema, practiceBatchSchema, type LearningSession, type Notebook, type PracticeBatch } from "../client";
import type { LearningEventInput } from "@/modules/workspace-contracts";

const NOTEBOOK_KEY = "intelligent-tutor:chemistry-notebook:v1";
const resultSchema = gradingSchema.extend({ questionId: z.string().uuid(), explanation: z.string(), answer: z.string() });
const responseStateSchema = z.record(z.string(), z.object({ answer: z.string().max(1200), usedHint: z.boolean(), result: resultSchema.nullable() }));
const savedPracticeSchema = z.object({ batch: practiceBatchSchema, answers: responseStateSchema });
type AnswerState = z.infer<typeof responseStateSchema>;
const emptyAnswer = () => ({ answer: "", usedHint: false, result: null as Grading | null });

export default function AdaptivePractice({ session, onLearningEvent }: {session: LearningSession; onLearningEvent?: (event: LearningEventInput) => void}) {
  const [notebook, setNotebook] = useState<Notebook | null>(null);
  const [batch, setBatch] = useState<PracticeBatch | null>(null);
  const [answers, setAnswers] = useState<AnswerState>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [ready, setReady] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const invalidateRequests = useCallback(() => { revision.current += 1; }, []);
  const storageKey = `intelligent-tutor:chemistry-practice:${session.id}`;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      let restored: Notebook | null = null;
      try {
        const raw = localStorage.getItem(NOTEBOOK_KEY);
        if (raw) { const parsed = notebookSchema.safeParse(JSON.parse(raw)); if (parsed.success) restored = parsed.data; }
        const saved = localStorage.getItem(storageKey);
        if (saved) { const parsed = savedPracticeSchema.safeParse(JSON.parse(saved)); if (parsed.success) { setBatch(parsed.data.batch); setAnswers(parsed.data.answers); } }
      } catch { setStorageError(true); }
      setNotebook(restored || { id: crypto.randomUUID(), history: [] }); setReady(true);
    });
    return () => { cancelAnimationFrame(frame); controllerRef.current?.abort(); invalidateRequests(); };
  }, [storageKey, invalidateRequests]);

  useEffect(() => {
    if (!ready || !notebook) return;
    try {
      localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(notebook));
      if (batch) localStorage.setItem(storageKey, JSON.stringify({ batch, answers }));
    } catch { /* Keep in-memory answers available even if browser storage is full. */ }
  }, [notebook, batch, answers, storageKey, ready]);

  const history = notebook?.history || [];
  const mastery = summarize(history);
  const focus = nextFocus(history);

  function store(nextNotebook: Notebook, nextBatch: PracticeBatch | null, nextAnswers: AnswerState) {
    try {
      localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(nextNotebook));
      if (nextBatch) localStorage.setItem(storageKey, JSON.stringify({ batch: nextBatch, answers: nextAnswers }));
    } catch { setStorageError(true); }
  }

  async function generate(mode: "adaptive" | "curated") {
    if (!notebook || busy) return;
    controllerRef.current?.abort();
    const controller = new AbortController(); controllerRef.current = controller;
    const current = ++revision.current;
    setBusy("questions"); setError("");
    try {
      const recentHistory = history.slice(-80);
      const compactHistory = recentHistory.map((a, index) => ({ ...a, answer: index >= recentHistory.length - 12 ? a.answer.slice(0, 400) : "", feedback: "" }));
      const raw = await chemistryRequest<unknown>({ action: "questions", templateId: TEMPLATE_ID, goal: session.goal, history: compactHistory, mode }, controller.signal);
      const next = practiceBatchSchema.parse(raw);
      if (current !== revision.current) return;
      setBatch(next); setAnswers({}); store(notebook, next, {});
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "本组练习未生成，请重试。"); }
    finally { if (current === revision.current) setBusy(""); }
  }

  function updateAnswer(id: string, patch: Partial<AnswerState[string]>) {
    setAnswers((old) => ({ ...old, [id]: { ...(old[id] || emptyAnswer()), ...patch } }));
  }

  async function submit(question: PublicQuestion) {
    const state = answers[question.id] || emptyAnswer();
    if (!state.answer.trim() || !notebook || busy) return;
    const controller = new AbortController(); controllerRef.current = controller;
    const current = ++revision.current;
    setBusy(question.id); setError("");
    try {
      const raw = await chemistryRequest<unknown>({ action: "answer", questionId: question.id, answer: state.answer, usedHint: state.usedHint }, controller.signal);
      const result = resultSchema.parse(raw);
      if (current !== revision.current) return;
      const attempt: Attempt = { id: crypto.randomUUID(), questionId: question.id, knowledgeId: question.knowledgeId, answer: state.answer, usedHint: state.usedHint, outcome: result.outcome, feedback: result.feedback, at: new Date().toISOString() };
      onLearningEvent?.({ type: "answer.submitted", knowledgeId: question.knowledgeId, outcome: result.outcome, usedHint: state.usedHint });
      const nextNotebook = { ...notebook, history: [...notebook.history, attempt].slice(-200) };
      const nextAnswers = { ...answers, [question.id]: { ...state, result } };
      setNotebook(nextNotebook); setAnswers(nextAnswers); store(nextNotebook, batch, nextAnswers);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "评价未完成，你的作答仍在。"); }
    finally { if (current === revision.current) setBusy(""); }
  }

  function exportHistory() {
    downloadText("ChemCorrector_知识点练习记录.txt", ["智慧教材 | ChemCorrector 知识点练习记录", `课题：${session.request}`, `学习目标：${session.goal}`, "", ...mastery.map((m) => `${knowledge[m.id].name}：${m.state}，${m.count} 道独立题目`), "", ...history.map((a) => `${new Date(a.at).toLocaleString("zh-CN")} | ${knowledge[a.knowledgeId].name}\n回答：${a.answer}\n评价：${({ correct: "正确", partial: "部分理解", incorrect: "需要调整", unscored: "暂不判定" })[a.outcome]}${a.usedHint ? "（使用提示）" : ""}\n反馈：${a.feedback}\n`)].join("\n"));
  }

  function clearPractice() {
    if (!notebook || busy) return;
    const clean = { ...notebook, history: [] };
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith("intelligent-tutor:chemistry-practice:")) localStorage.removeItem(key);
      }
      localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(clean));
    } catch { setStorageError(true); }
    setNotebook(clean); setBatch(null); setAnswers({}); setConfirmClear(false); setError("");
  }

  return <section className="cl-practice" aria-labelledby="cl-practice-title">
    <div className="cl-practice-header"><div><span><Sparkles size={16}/>让下一题，更贴近你的理解</span><h2 id="cl-practice-title">知识点练习</h2><p>结合你的观察与作答，调整接下来值得思考的问题。</p></div><button className="cl-text-button" onClick={exportHistory} disabled={!history.length}><ArrowDownToLine size={14}/>导出练习记录</button></div>
    <div className="cl-mastery" aria-label="知识点学习记录">{mastery.map((item) => <div key={item.id} className={item.state === "建议巩固" ? "needs-practice" : ""}><strong>{knowledge[item.id].name}</strong><span>{item.state}</span><small>{item.count === 0 ? "从这次作答开始了解" : `${item.count} 道独立题目 · ${item.independent} 次独立答对`}</small></div>)}</div>
    <div className="cl-practice-plan"><p><Lightbulb size={15}/>接下来关注：{focus.map((id) => knowledge[id].name).join("、")}</p><small>提示后答对与重答会保留，但不会重复计为独立掌握。</small></div>
    <div className="cl-practice-actions"><button className="cc-button" disabled={!ready || !!busy} onClick={() => void generate("adaptive")}>{busy === "questions" ? <LoaderCircle size={15} className="cl-spin"/> : <Sparkles size={15}/>} {busy === "questions" ? "正在设计练习" : batch ? "调整下一组练习" : "生成我的练习"}</button><button className="cl-text-button" disabled={!ready || !!busy} onClick={() => void generate("curated")}>使用精选练习<ArrowRight size={13}/></button></div>
    {error && <p className="cl-error" role="alert">{error}</p>}
    {storageError && <p className="cl-storage-note" role="status">此浏览器暂时无法保存练习记录。可以先导出，避免离开页面后丢失。</p>}
    {batch && <div className="cl-questions"><div className="cl-batch-heading"><span>{batch.source === "model" ? "为这次学习设计的问题" : "本课精选练习"}</span><small>3 道题 · 观察、理解、解释</small></div>{batch.questions.map((question, index) => {
      const state = answers[question.id] || emptyAnswer();
      const graded = state.result;
      return <article key={question.id} className="cl-question">
        <div className="cl-question-meta"><span>0{index + 1}</span><strong>{({choice: "选择题", fill: "填空题", explanation: "解释题"})[question.type]}</strong><small>{knowledge[question.knowledgeId].name} · {question.basis === "materials" ? "观察证据" : "化学知识"}</small></div>
        <h3>{question.stem}</h3>
        {question.type === "choice" ? <div className="cl-question-options" role="group" aria-label={`第${index + 1}题选项`}>{question.options.map((option, i) => {
          const key = String.fromCharCode(65 + i);
          return <button key={key} aria-pressed={state.answer === key} className={state.answer === key ? "is-selected" : ""} disabled={!!graded || !!busy} onClick={() => updateAnswer(question.id, { answer: key })}><span>{key}</span>{option.replace(/^\s*[A-D][.．、)）:：]\s*/i, "")}{state.answer === key && <Check size={15}/>}</button>;
        })}</div> : <label className="cl-answer-field"><span>{question.type === "fill" ? `第${index + 1}题填空答案` : `第${index + 1}题解释`}</span><textarea rows={question.type === "fill" ? 2 : 4} maxLength={1200} disabled={!!graded || !!busy} value={state.answer} onChange={(event) => updateAnswer(question.id, {answer: event.target.value})} placeholder={question.type === "fill" ? "填写你的答案" : "先给出判断，再写出证据与理由"}/></label>}
        <div className="cl-question-actions"><button className="cl-text-button" disabled={!!graded || !!busy || state.usedHint} onClick={() => updateAnswer(question.id, {usedHint: true})}><Lightbulb size={14}/>{state.usedHint ? "已查看提示" : "给我一点提示"}</button>{graded ? <button className="cl-text-button" disabled={!!busy} onClick={() => updateAnswer(question.id, {result: null})}><RotateCcw size={13}/>再想一遍</button> : <button className="cc-button cc-button-small" disabled={!state.answer.trim() || !!busy} onClick={() => void submit(question)}>{busy === question.id && <LoaderCircle size={14} className="cl-spin"/>}提交作答<ArrowRight size={13}/></button>}</div>
        {state.usedHint && <p className="cl-question-hint">{question.hint}</p>}
        {graded && <div className={`cl-feedback ${graded.outcome}`} role="status"><strong>{({correct: "这个判断有依据", partial: "已经理解了一部分", incorrect: "换一个角度，再想一想", unscored: "暂时保留判断"})[graded.outcome]}</strong><p>{graded.feedback}</p><details><summary>查看本题依据</summary><p>{graded.explanation}</p><small>参考答案：{graded.answer}</small></details></div>}
      </article>;
    })}</div>}
    <div className="cl-notebook-note"><span>学习记录保存在此浏览器，供你继续学习和回看。</span>{history.length > 0 && <button className="cl-text-button" disabled={!!busy} onClick={() => setConfirmClear(true)}>清空练习记录</button>}</div>
    {confirmClear && <div className="cl-clear-confirm" role="alertdialog" aria-label="确认清空练习记录"><p>清空此浏览器的知识点作答记录与练习草稿？可以先导出记录，再继续操作。</p><div><button className="cl-text-button" onClick={() => setConfirmClear(false)}>取消</button><button className="cc-button cc-button-small" onClick={clearPractice}>确认清空记录</button></div></div>}
  </section>;
}
