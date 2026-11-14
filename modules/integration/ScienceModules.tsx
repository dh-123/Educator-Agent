"use client";
import { useState } from "react";
import { MechanicsWorkspace } from "../mechanics/workspace";
import { ElectricityWorkspace } from "../electricity/workspace";
import ChemistryWorkspace from "../chemistry/workspace";
import type { ModuleSnapshot, WorkspaceRecord } from "../workspace-contracts";
import type { MechanicsRecord } from "../mechanics/domain/experiment";
import type { Subject } from "../contracts";
import { useBrowserDraft } from "../shared/useBrowserDraft";

type HandoffRecord = WorkspaceRecord & MechanicsRecord & { subject?: Subject };

export default function ScienceModules() {
  const [subject, setSubject] = useState("electricity");
  const [records, setRecords] = useBrowserDraft<HandoffRecord[]>("science.module-handoff.records.v1", []);
  const [restore, setRestore] = useState<{ record: HandoffRecord; id: number }>();
  const save = (record: HandoffRecord) => setRecords(previous => [record, ...previous].slice(0, 100));
  const saveMechanics = (record: MechanicsRecord) => save({ ...record, subject: "mechanics" });
  const saveElectricity = (record: WorkspaceRecord) => save({ ...record, subject: "electricity" });
  const saveChemistry = (record: WorkspaceRecord) => save({ ...record, subject: "chemistry" });
  return <main style={{ maxWidth: 1440, margin: "auto", padding: 24, background: "#f6f8fb", color: "#425b66" }}>
    <h1>科学实验模块</h1><p>独立交付入口；力学、电学、化学工作台分别运行，化学模块不依赖其它学科业务代码。</p>
    <nav aria-label="交付模块" style={{ display: "flex", gap: 12, margin: "20px 0" }}>{["electricity", "mechanics", "chemistry"].map(id => <button key={id} aria-pressed={subject === id} onClick={() => setSubject(id)} style={{ padding: "10px 20px" }}>{id === "mechanics" ? "力学" : id === "electricity" ? "电学" : "化学"}</button>)}</nav>
    {subject === "mechanics" ? <MechanicsWorkspace key={restore?.id} onRecord={saveMechanics} restore={restore?.record.mechanics ? { experiment: restore.record.mechanics, id: restore.id } : undefined}/>
      : subject === "chemistry" ? <ChemistryWorkspace key={restore?.id} onRecord={saveChemistry}/>
        : <ElectricityWorkspace key={restore?.id} onRecord={saveElectricity} initialState={restore?.record.experiment as ModuleSnapshot | undefined}/>}
    <details style={{ marginTop: 20 }}><summary>本机探索记录（{records.length}）</summary>{records.map((record, index) => <button key={index} onClick={() => { setSubject(record.subject ?? record.experiment?.module ?? "mechanics"); setRestore({ record, id: Date.now() }); }} style={{ display: "block", margin: 8 }}>{record.name} · 恢复条件</button>)}</details>
  </main>;
}
