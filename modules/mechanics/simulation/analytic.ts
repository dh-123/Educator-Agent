import type { MechanicsEvidence } from "../domain/types";
import type { Snapshot } from "./engine";

export function pulleyMotion(time: number, evidence: MechanicsEvidence): Snapshot {
  if (!evidence.answer.moving) return { time: 0, along: 0, v: 0, done: 1 };
  const duration = Math.sqrt(2 * (134 / 40) / evidence.answer.a);
  const t = Math.min(time, duration);
  return { time: t, along: Math.min(0.5 * evidence.answer.a * t * t * 40, 134), v: evidence.answer.a * t, done: time >= duration ? 1 : 0 };
}

export function springMotion(time: number, evidence: MechanicsEvidence, parameters: Record<string, number>): Snapshot {
  const duration = 3 * evidence.answer.period, t = Math.min(time, duration);
  const x = parameters.amplitude * Math.cos(evidence.answer.omega * t);
  const v = -parameters.amplitude * evidence.answer.omega * Math.sin(evidence.answer.omega * t);
  return { time: t, blockX: x * 450, x, v, Ek: 0.5 * parameters.mass * v * v, Ep: 0.5 * parameters.k * x * x, done: time >= duration ? 1 : 0 };
}
