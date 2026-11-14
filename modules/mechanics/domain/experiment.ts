import type { MechanicsSceneType } from "./types";
export type ExperimentConditions = { model: MechanicsSceneType; parameters: Record<string, number>; prediction?: number };
export type MechanicsRecord = { name: string; detail: string; mechanics?: ExperimentConditions; measured?: Record<string, number> };
export type ExperimentContext = { model: string; title: string; parameters: Record<string, number> };
