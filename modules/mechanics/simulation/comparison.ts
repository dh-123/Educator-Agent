import type { MechanicsEvidence } from "../domain/types";
import { createSimulation, FIXED_STEP, PIXELS_PER_METRE, type Simulation, type Snapshot, type TrailPoint } from "./engine";
import { pulleyMotion, springMotion } from "./analytic";

// At this center position the 56px-wide block's leading edge reaches the 520px ramp toe.
export const COMPARISON_INCLINE_END = 492;
export const COMPARISON_DISTANCE = (COMPARISON_INCLINE_END - 80) / PIXELS_PER_METRE;
export type ComparisonTrial = { slot: string; parameters: Record<string, number>; evidence: MechanicsEvidence };
export type TrialFrame = { state: Snapshot; stationary: boolean; arrivedAt: number | null; trail: readonly TrailPoint[] };
export type ComparisonFrame = { time: number; done: boolean; trials: TrialFrame[] };

export function isStationary(trial: ComparisonTrial) {
  return trial.evidence.scene.type === "incline" ? !trial.evidence.answer.sliding : trial.evidence.scene.type === "pulley" ? !trial.evidence.answer.moving : false;
}

export function initialTrialState(trial: ComparisonTrial): Snapshot {
  switch (trial.evidence.scene.type) {
    case "incline": return { time: 0, along: 80, distance: 0, v: 0, done: 0 };
    case "collision": return { time: 0, x1: 180, x2: 520, v1: trial.parameters.v0, v2: 0, collided: 0, collisionTime: -1, done: 0 };
    case "pulley": return pulleyMotion(0, trial.evidence);
    case "spring": return springMotion(0, trial.evidence, trial.parameters);
  }
}

export function initialComparison(trials: ComparisonTrial[]): ComparisonFrame {
  return { time: 0, done: trials.every(isStationary), trials: trials.map(trial => ({ state: initialTrialState(trial), stationary: isStationary(trial), arrivedAt: null, trail: [] })) };
}

export function createComparison(trials: ComparisonTrial[]) {
  let frame = initialComparison(trials), ticks = 0, disposed = false;
  const engines: (Simulation | null)[] = trials.map(trial => {
    if (isStationary(trial)) return null;
    const kind = trial.evidence.scene.type;
    return kind === "incline" || kind === "collision" ? createSimulation(kind, trial.parameters, { inclineEnd: COMPARISON_INCLINE_END }) : null;
  });
  return {
    read: () => frame,
    step: () => {
      if (disposed || frame.done) return frame;
      const time = ++ticks * FIXED_STEP;
      const next = trials.map((trial, i): TrialFrame => {
        const previous = frame.trials[i];
        if (previous.stationary || previous.arrivedAt !== null) return previous;
        const kind = trial.evidence.scene.type;
        const state = engines[i]?.step() ?? (kind === "pulley" ? pulleyMotion(time, trial.evidence) : springMotion(time, trial.evidence, trial.parameters));
        return { state, stationary: false, arrivedAt: state.done ? state.time : null, trail: engines[i]?.readTrail() ?? [] };
      });
      frame = { time, trials: next, done: next.every(trial => trial.stationary || trial.arrivedAt !== null) };
      return frame;
    },
    dispose: () => { disposed = true; engines.forEach(engine => engine?.dispose()); },
  };
}
