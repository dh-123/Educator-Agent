"use client";

import type { WorkspaceProps } from "@/modules/workspace-contracts";
import ChemistryLearningWorkspace from "./ChemistryWorkspace";

export type ChemistryWorkspaceProps = Pick<WorkspaceProps, "onRecord">;

/** Host adapter: keep the chemistry feature API independent from the studio shell. */
export default function ChemistryModuleWorkspace({ onRecord }: ChemistryWorkspaceProps) {
  return (
    <ChemistryLearningWorkspace
      onSave={(detail) => onRecord?.({ name: "ChemCorrector 化学学习", detail })}
    />
  );
}
