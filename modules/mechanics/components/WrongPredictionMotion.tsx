"use client";

import { useEffect, useState, type ComponentType } from "react";
import type { MechanicsEvidence } from "../domain/types";
import type { SceneProps } from "./scenes";
import AnimatedScene from "./AnimatedScene";
import "./learning-support.css";

type MotionMode = "accelerate" | "decelerate" | "steady" | "still" | "reverse" | "oscillate" | "collision-bounce" | "collision-stick";
type SceneComponent = ComponentType<SceneProps>;

function inferMode(answer: string, knowledgeId: string, prompt: string): MotionMode {
  const value = answer.replace(/\s/g, "");
  if (knowledgeId === "spring.prediction") return /保持为零|都为零|不动|静止|动能为0|动能为零|势能最大|速度为零/.test(value) ? "still" : "oscillate";
  if (knowledgeId === "pulley.prediction") {
    if (/T\s*<|小于/.test(value)) return "accelerate";
    if (/T\s*>|大于/.test(value)) return "reverse";
    if (/T\s*=|等于/.test(value)) return "still";
  }
  if (/立即静止|保持静止|静止|停下来|停止|不动/.test(value)) return "still";
  if (/减速|速度减小/.test(value)) return "decelerate";
  if (/反转|反向|上滑|向上/.test(value)) return "reverse";
  if (/匀速|速度不变/.test(value)) return "steady";
  if (knowledgeId === "collision.prediction") {
    if (/e\s*=\s*1(?:\.0*)?|弹性碰撞/i.test(prompt)) return /不守恒|损失|转化/.test(value) ? "collision-stick" : "collision-bounce";
    if (/动能.*守恒|弹性碰撞|反弹/.test(value)) return "collision-bounce";
    return "collision-stick";
  }
  if (/加速|增大|继续下滑|继续运动/.test(value)) return "accelerate";
  return "steady";
}

function getWrongState(mode: MotionMode, evidence: MechanicsEvidence, values: Record<string, number>, time: number): Record<string, number> {
  const phaseFor = (duration: number) => Math.min(time % (duration + 0.25), duration);
  if (evidence.scene.type === "incline") {
    if (mode === "still") return { along: 80, v: 0, time, done: 0 };
    const travel = 400;
    if (mode === "steady") {
      const speed = 60;
      const duration = travel / speed;
      const phase = phaseFor(duration);
      return { along: 80 + speed * phase, v: phase === duration ? 0 : 1, time, done: 0 };
    }
    if (mode === "decelerate") {
      const initialSpeed = 2.2 * 60;
      const deceleration = initialSpeed ** 2 / (2 * travel);
      const duration = initialSpeed / deceleration;
      const phase = phaseFor(duration);
      return { along: 80 + initialSpeed * phase - 0.5 * deceleration * phase ** 2, v: Math.max(0, initialSpeed - deceleration * phase) / 60, time, done: 0 };
    }
    if (mode === "reverse") {
      const acceleration = 36;
      const duration = Math.sqrt(2 * 55 / acceleration);
      const phase = phaseFor(duration);
      return { along: 80 - 0.5 * acceleration * phase ** 2, v: phase === duration ? 0 : -acceleration * phase / 60, time, done: 0 };
    }
    const acceleration = Math.max(0.7, evidence.answer.a || 1.2) * 60;
    const duration = Math.sqrt(2 * travel / acceleration);
    const phase = phaseFor(duration);
    return { along: 80 + 0.5 * acceleration * phase ** 2, v: phase === duration ? 0 : acceleration * phase / 60, time, done: 0 };
  }
  if (evidence.scene.type === "pulley") {
    const distance = 134;
    const acceleration = Math.max(0.7, evidence.answer.a || 1.2) * 40;
    if (mode === "still") return { along: 0, v: 0, time, done: 0 };
    if (mode === "reverse") {
      const duration = Math.sqrt(2 * distance / acceleration);
      const phase = phaseFor(duration);
      return { along: -0.5 * acceleration * phase ** 2, v: phase === duration ? 0 : -acceleration * phase / 40, time, done: 0 };
    }
    if (mode === "decelerate") {
      const initialSpeed = 80;
      const deceleration = initialSpeed ** 2 / (2 * distance);
      const duration = initialSpeed / deceleration;
      const phase = phaseFor(duration);
      return { along: initialSpeed * phase - 0.5 * deceleration * phase ** 2, v: Math.max(0, initialSpeed - deceleration * phase) / 40, time, done: 0 };
    }
    if (mode === "steady") {
      const duration = distance / 40;
      const phase = phaseFor(duration);
      return { along: 40 * phase, v: phase === duration ? 0 : 1, time, done: 0 };
    }
    const duration = Math.sqrt(2 * distance / acceleration);
    const phase = phaseFor(duration);
    return { along: 0.5 * acceleration * phase ** 2, v: phase === duration ? 0 : acceleration * phase / 40, time, done: 0 };
  }
  if (evidence.scene.type === "collision") {
    const restitution = values.e === 1 ? 0 : 1;
    const { m1, m2, v0 } = values;
    const collisionTime = 262 / Math.max(60 * v0, 1);
    const v1After = ((m1 - restitution * m2) / (m1 + m2)) * v0;
    const v2After = ((1 + restitution) * m1 / (m1 + m2)) * v0;
    const x1AtCollision = 180 + 60 * v0 * collisionTime;
    const boundaryTimes = [
      v1After > 0 ? (740 - x1AtCollision) / (60 * v1After) : v1After < 0 ? (x1AtCollision - 65) / (-60 * v1After) : Infinity,
      v2After > 0 ? (740 - 520) / (60 * v2After) : Infinity,
    ];
    const duration = collisionTime + Math.max(0, Math.min(...boundaryTimes));
    const t = phaseFor(duration);
    const after = Math.max(0, t - collisionTime);
    const collided = t >= collisionTime;
    return {
      x1: 180 + 60 * v0 * Math.min(t, collisionTime) + 60 * v1After * after,
      x2: 520 + 60 * v2After * after,
      v1: collided ? v1After : v0,
      v2: collided ? v2After : 0,
      collided: collided ? 1 : 0,
      collisionTime,
      time: t,
      done: 0,
    };
  }
  const amplitude = evidence.answer.amplitude;
  const omega = evidence.answer.omega;
  const mass = values.mass;
  const t = time % evidence.answer.period;
  const spring = values.k;
  if (mode === "still") return { x: amplitude, blockX: amplitude * 450, v: 0, Ek: 0, Ep: 0.5 * spring * amplitude ** 2, time: t, done: 0 };
  const x = amplitude * Math.cos(omega * t);
  const v = -amplitude * omega * Math.sin(omega * t);
  return { x, blockX: x * 450, v, Ek: 0.5 * mass * v ** 2, Ep: 0.5 * spring * x ** 2, time: t, done: 0 };
}

export default function WrongPredictionMotion({
  Scene, evidence, values, selectedAnswer, prompt, diagramViewBox, active,
}: {
  Scene: SceneComponent;
  evidence: MechanicsEvidence;
  values: Record<string, number>;
  selectedAnswer: string;
  prompt: string;
  diagramViewBox?: string;
  active: boolean;
}) {
  const [time, setTime] = useState(0);
  const mode = inferMode(selectedAnswer, `${evidence.scene.type}.prediction`, prompt);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = 0;
    let lastUpdate = 0;
    let accumulated = 0;
    const tick = (now: number) => {
      if (last) {
        const delta = Math.min(0.1, (now - last) / 1000);
        accumulated += delta;
        if (now - lastUpdate >= 50) {
          setTime(current => (current + accumulated) % 60);
          accumulated = 0;
          lastUpdate = now;
        }
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  const state = getWrongState(mode, evidence, values, time);
  return <section className="mmlab-wrong-prediction-motion" aria-label="错误预测运动动画">
    <strong className="mmlab-motion-side-label">错误预测 · {selectedAnswer}</strong>
    <div className="mmlab-wrong-prediction-scene"><AnimatedScene Scene={Scene} evidence={evidence} values={values} state={state} showForces showReference={false} diagramViewBox={diagramViewBox} compact playing elapsed={time} observed/></div>
  </section>;
}
