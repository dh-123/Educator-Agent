"use client";

import { useEffect, useRef, useState } from "react";
import { getInclineGuidance, type InclineMisconception } from "../domain/incline-guidance";
import ComparisonPlayer, { type ComparisonHandle } from "./ComparisonPlayer";

export default function InclineGuidedComparison({ misconception, active, onBeforePlay, onPractice, onObserved }: {
  misconception: InclineMisconception;
  active: boolean;
  onBeforePlay: () => void;
  onPractice?: () => void;
  onObserved?: () => void;
}) {
  const [guide] = useState(() => getInclineGuidance(misconception));
  const [prediction, setPrediction] = useState<number | null>(null);
  const [observed, setObserved] = useState(false);
  const section = useRef<HTMLElement>(null);
  const comparison = useRef<ComparisonHandle>(null);
  useEffect(() => { section.current?.scrollIntoView({ block: "start" }); }, []);

  return <section ref={section} aria-label={guide.title} className="mmlab-prediction-analysis">
    <h2>{guide.title}</h2>
    <p>{guide.hint}</p>
    <p>{guide.trials.map(({ slot, parameters }) =>
      `${slot} 组：倾角 ${parameters.theta}°，质量 ${parameters.mass} kg，静摩擦因数 ${parameters.muStatic}，动摩擦因数 ${parameters.mu}`).join("。")}。</p>
    {prediction === null ? <fieldset>
      <legend>{guide.question}</legend>
      {guide.options.map((option, index) => <button className="mmlab-btn" key={option} onClick={() => setPrediction(index)}>{option}</button>)}
    </fieldset> : <>
      <p>你预测：{guide.options[prediction]}。同步播放并观察两组的运动。</p>
      <ComparisonPlayer trials={guide.trials} active={active} onBeforePlay={onBeforePlay} controlRef={comparison} onObserved={observed ? undefined : () => { setObserved(true); onObserved?.(); }} />
    </>}
    {observed && <div role="status">
      <p>{prediction === guide.answerIndex ? "预测与观察一致。" : "观察结果与预测不同。"}正确判断：{guide.options[guide.answerIndex]}。</p>
      {onPractice && <button className="mmlab-btn primary" onClick={onPractice}>做一道针对题</button>}
    </div>}
  </section>;
}
