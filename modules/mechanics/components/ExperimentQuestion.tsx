"use client";

import "./question.css";

export type QuestionField = { key: string; label: string; text: string; currentText?: string };
const situations: Record<string, [string, string]> = {
  incline: ["一个滑块放在斜面上，实验条件如下。", "从静止释放，判断滑块是否运动；若运动，分析受力与加速度。"],
  pulley: ["桌面滑块 A 与悬挂物 B 通过理想轻绳、光滑定滑轮连接，实验条件如下。", "从静止释放，判断系统是否运动，并分析加速度与绳张力。"],
  collision: ["水平无摩擦轨道上，小车 1 撞向初始静止的小车 2，实验条件如下。", "求碰撞后两车速度，并比较碰撞前后的总动量和总动能。"],
  spring: ["水平无摩擦面上的理想弹簧振子，实验条件如下。", "从最大正位移处静止释放，分析周期及动能与弹性势能的转化。"],
};

export default function ExperimentQuestion({ model, fields, changed, fixed, deviated, onFix, onFollow, onRestore }: {
  model: string; fields: QuestionField[]; changed: string[]; fixed: boolean; deviated: boolean;
  onFix: () => void; onFollow: () => void; onRestore: () => void;
}) {
  const [intro, task] = situations[model];
  return <section className="mmlab-live-question" aria-label="实验题目" data-question-mode={fixed ? "fixed" : "live"}>
    <div className="mmlab-question-heading"><strong>实验题目</strong><small>{fixed ? "固定题目" : "随参数实时更新"}</small></div>
    <p>{intro}</p>
    <p className="mmlab-question-values">{fields.map(field => <span key={field.key}>{field.label}：<mark key={field.text} className={!fixed && changed.includes(field.key) ? "is-updated" : ""} data-question-parameter={field.key}>{field.text}</mark>；</span>)}重力加速度 g = 9.8 m/s²。</p>
    <p>{task}</p>
    <div className="mmlab-question-actions">{fixed ? <button className="mmlab-link" onClick={onFollow}>改为跟随实验参数</button> : <button className="mmlab-link" onClick={onFix}>固定当前题目</button>}</div>
    {fixed && <div className={`mmlab-question-status${deviated ? " is-deviated" : ""}`} role="status">{deviated ? <>当前实验条件已偏离原题，动画与解析使用当前实验参数。<ul>{fields.filter(f => f.currentText !== f.text).map(f => <li key={f.key}>{f.label}：题目 {f.text} → 当前 {f.currentText}</li>)}</ul><button className="mmlab-link" onClick={onRestore}>恢复题目条件</button></> : "当前实验条件与题目一致。"}</div>}
  </section>;
}
