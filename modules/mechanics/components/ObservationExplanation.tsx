"use client";
import { useEffect, useRef } from "react";
import { explainObservation, type Observation } from "../domain/observation";

export default function ObservationExplanation({ id, observation, onClose, onDerivation }: {
  id: string; observation: Observation; onClose: () => void; onDerivation: () => void;
}) {
  const target = useRef<HTMLElement | null>(null);
  const explanation = explainObservation(observation);
  useEffect(() => {
    target.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
    target.current?.focus({ preventScroll: true });
  }, []);
  return <section ref={target} id={id} tabIndex={-1} className="mmlab-observation-explanation" aria-label="本次观察解释">
    <div className="mmlab-question-heading"><strong>本次观察解释</strong><button className="mmlab-link" onClick={onClose}>收起解释</button></div>
    <p className="mmlab-mode-hint">基于本次实验截至 {observation.time.toFixed(3)} s 的观察快照与本地计算，动画已暂停。</p>
    <dl><dt>观察现象</dt><dd>{explanation.phenomenon}</dd><dt>受力原因</dt><dd>{explanation.cause}</dd><dt>结论</dt><dd>{explanation.conclusion}</dd></dl>
    <button className="mmlab-link" onClick={onDerivation}>查看完整推导 →</button>
  </section>;
}
