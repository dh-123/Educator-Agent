import type { Ref } from "react";
export type ModuleId = "mechanics" | "electricity" | "chemistry";
export type ModuleSnapshot = { module: ModuleId; schemaVersion: 1; experimentId: string; state: Record<string, unknown> };
export type WorkspaceRecord = { name: string; detail: string; experiment?: ModuleSnapshot };
export type WorkspaceHandle = { pause: () => void };
export type WorkspaceProps = { active?: boolean; initialState?: ModuleSnapshot; onStateChange?: (state: ModuleSnapshot) => void; onRecord?: (record: WorkspaceRecord) => void; controlRef?: Ref<WorkspaceHandle> };
