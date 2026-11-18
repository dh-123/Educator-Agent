import type { ComponentType } from "react";

import type { Subject } from "./subjects.generated";
export type { Subject } from "./subjects.generated";
export interface ExperimentSceneProps {
  running?: boolean;
  connected?: boolean;
  value?: number;
  compact?: boolean;
  onToggle?: () => void;
}
export interface SubjectConfig {
  name: string; product: string; eyebrow: string; title: string;
  description: string; question: string; options: readonly string[]; correct: number;
  hint: string; explanation: string; goal: string; tags: readonly string[];
  parameter: string; unit: string; min: number; max: number; initial: number;
  action: string; active: string; inactive: string; preview: boolean;
  sceneTitle: string; legend: string; sceneHelp: string;
  precision: number; step: number; switchHelp: string; observationPrompt: string;
}
export interface Lesson {
  subject: Subject; title: string; subtitle: string; level: string; time: string; number: string;
}
export interface SubjectModule {
  id: Subject;
  config: SubjectConfig;
  lesson: Lesson;
  Scene: ComponentType<ExperimentSceneProps>;
}
