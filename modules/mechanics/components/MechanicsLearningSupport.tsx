"use client";

import { useMemo, useState } from "react";
import type { LearningAssessment, LearningEvent, LearningEventInput } from "@/modules/workspace-contracts";
import { getPracticeForKnowledge } from "../learning/practice-bank";
import "./learning-support.css";

const knowledgeNames: Record<string, string> = {
  "incline.prediction": "斜面受力与运动",
  "pulley.prediction": "滑轮系统受力",
  "collision.prediction": "碰撞与守恒",
  "spring.prediction": "弹簧振子能量",
};

export default function MechanicsLearningSupport({ events, assessments, onLearningEvent }: {
  events: LearningEvent[];
  assessments: LearningAssessment[];
  onLearningEvent: (event: LearningEventInput) => void;
}) {
  const [practiceKnowledge, setPracticeKnowledge] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [result, setResult] = useState<"correct" | "incorrect" | null>(null);
  const stats = useMemo(() => {
    const ids = [...new Set(events.map((event) => event.knowledgeId))];
    return ids.map((knowledgeId) => {
      const recent = events.filter((event) => event.knowledgeId === knowledgeId).slice(-5);
      const correct = recent.filter((event) => event.outcome === "correct").length;
      return { knowledgeId, correct, count: recent.length, stable: recent.length >= 2 && recent.slice(-2).every((event) => event.outcome === "correct") };
    });
  }, [events]);
  const question = practiceKnowledge ? getPracticeForKnowledge(practiceKnowledge) : undefined;

  function misconceptionGroups(knowledgeId: string) {
    const counts = new Map<string, { label: string; count: number }>();
    const recent = events.filter((event) => event.knowledgeId === knowledgeId).slice(-5);
    for (const event of recent.filter((item) => item.outcome !== "correct" && item.misconceptionId)) {
      const id = event.misconceptionId!;
      const current = counts.get(id) ?? { label: event.misconceptionLabel || "同类概念错误", count: 0 };
      current.count += 1;
      counts.set(id, current);
    }
    return [...counts.entries()].map(([id, value]) => ({ id, ...value })).sort((a, b) => b.count - a.count).slice(0, 2);
  }

  function openPractice(knowledgeId: string) {
    setPracticeKnowledge(knowledgeId);
    setSelected(null);
    setResult(null);
  }

  function submitPractice() {
    if (!question || selected === null || result) return;
    const correct = selected === question.answerIndex;
    setResult(correct ? "correct" : "incorrect");
    onLearningEvent({
      type: "answer.submitted", knowledgeId: question.knowledgeId,
      outcome: correct ? "correct" : "incorrect",
      misconceptionId: correct ? undefined : question.misconceptionIds[selected],
      misconceptionLabel: correct ? undefined : question.misconceptionLabels[selected],
    });
  }

  if (events.length === 0) return <section className="mmlab-learning-support" aria-label="力学学习记录">
    <header><div><span>LEARNING REVIEW</span><h3>力学学习记录与针对性练习</h3></div><small>答题结果保存在本机</small></header>
    <p className="mmlab-learning-empty">完成并揭晓一次预测后，这里会记录知识点表现；同类错误出现多次时，会提供对应的巩固题。</p>
  </section>;

  return <section className="mmlab-learning-support" aria-label="力学学习记录与补救练习">
    <header><div><span>LEARNING REVIEW</span><h3>力学学习记录与针对性练习</h3></div><small>近期 {events.length} 条记录</small></header>
    <div className="mmlab-learning-stats">{stats.map((item) => <article key={item.knowledgeId}>
      <strong>{knowledgeNames[item.knowledgeId] ?? item.knowledgeId}</strong>
      <span>{item.stable ? "近期稳定" : item.count >= 2 ? "建议巩固" : "继续观察"}</span>
      <small>最近 {item.count} 次中答对 {item.correct} 次</small>
    </article>)}</div>
    {assessments.length > 0 && <div className="mmlab-learning-findings">
      {assessments.map((assessment) => <article key={assessment.knowledgeId}>
        <div><strong>{assessment.summary}</strong><small>{assessment.evidence}</small></div>
        {misconceptionGroups(assessment.knowledgeId).map((item) => <p className="mmlab-misconception" key={item.id}>常见错误 · {item.label}（{item.count} 次）</p>)}
        <p>{assessment.intervention}</p>
        {getPracticeForKnowledge(assessment.knowledgeId) && <button className="mmlab-learning-button" onClick={() => openPractice(assessment.knowledgeId)}>练习这个知识点</button>}
      </article>)}
    </div>}
    {question && <div className="mmlab-targeted-practice">
      <div className="mmlab-practice-title"><strong>针对性练习</strong><button onClick={() => openPractice("")}>收起</button></div>
      <p>{question.prompt}</p>
      <div className="mmlab-practice-options">{question.options.map((option, index) => <button key={option} disabled={!!result} aria-pressed={selected === index} className={`${selected === index ? "is-selected" : ""}${result && selected === index ? result === "correct" ? " is-correct" : " is-incorrect" : ""}`} onClick={() => setSelected(index)}>{String.fromCharCode(65 + index)}. {option}</button>)}</div>
      {!result ? <button className="mmlab-learning-button" disabled={selected === null} onClick={submitPractice}>提交答案</button> : <p role="status" className={result === "correct" ? "mmlab-practice-feedback is-correct" : "mmlab-practice-feedback is-incorrect"}>{result === "correct" ? "回答正确。" : "这次还需要再想一步。"}{question.explanation}</p>}
    </div>}
  </section>;
}
