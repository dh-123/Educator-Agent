"use client";

import { useImperativeHandle } from "react";
import type { WorkspaceProps } from "@/modules/workspace-contracts";
import ChemistryLearningWorkspace from "./ChemistryWorkspace";

export type ChemistryWorkspaceProps = WorkspaceProps;

/** Host adapter: keep the chemistry feature API independent from the studio shell. */
export default function ChemistryModuleWorkspace({ onRecord, onLearningEvent, initialState, onStateChange, controlRef }: ChemistryWorkspaceProps) {
  useImperativeHandle(controlRef, () => ({ pause: () => undefined }), []);
  return (
    <ChemistryLearningWorkspace
      onSave={(detail) => onRecord?.({ name: "ChemCorrector 化学学习", detail })}
      onLearningEvent={onLearningEvent}
      initialState={initialState}
      onStateChange={onStateChange}
    />
  );
}
