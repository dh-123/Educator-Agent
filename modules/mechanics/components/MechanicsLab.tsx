"use client";

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { solveCollision, solveIncline, solvePulley, solveSpring } from "../domain/solver";
import type { MechanicsEvidence } from "../domain/types";
import { CollisionScene, InclineScene, PulleyScene, SpringScene, type SceneProps } from "./scenes";
import SandboxLab, { type SandboxHandle } from "./SandboxLab";
import type { ExperimentConditions, ExperimentContext, MechanicsRecord } from "../domain/experiment";
import type { LearningEventInput } from "@/modules/workspace-contracts";
import { derivationRequestSchema } from "../domain/derivation";
import ComparisonPlayer, { type ComparisonHandle } from "./ComparisonPlayer";
import { pulleyMotion, springMotion } from "../simulation/analytic";
import AnimatedScene, { type SceneHandle } from "./AnimatedScene";
import { inclineDiagram, interpolateSnapshot } from "../simulation/presentation";
import { getPrediction } from "../domain/learning";
import CausalAnalysis, { PredictionAnalysis } from "./CausalAnalysis";
import InclineGuidedComparison from "./InclineGuidedComparison";
import { getInclineGuidance, isInclineMisconception, type InclineMisconception } from "../domain/incline-guidance";
import ExperimentQuestion from "./ExperimentQuestion";
import ParameterNumber from "./ParameterNumber";
import ObservationExplanation from "./ObservationExplanation";
import WrongPredictionMotion from "./WrongPredictionMotion";
import type { Observation } from "../domain/observation";
import { createSimulation, FIXED_STEP, type Simulation, type Snapshot } from "../simulation/engine";

type Values = Record<string, number>;
type State = Record<string, number>;
type Stat = { k: string; v: string; u: string };
type Legend = { name: string; color: string; val: string };
type SliderDef = { kind: "slider"; key: string; label: string; min: number; max: number; step: number; unit?: string; dec: number };
type ChoiceDef = { kind: "choice"; key: string; label: string; options: { label: string; value: number }[] };
type ParamDef = SliderDef | ChoiceDef;

interface ModelDef {
  id: string;
  label: string;
  title: string;
  question: string;
  params: ParamDef[];
  defaults: Values;
  solve: (v: Values) => MechanicsEvidence;
  canPlay: (e: MechanicsEvidence, v: Values) => boolean;
  motion: (t: number, e: MechanicsEvidence, v: Values) => State; // 返回含 done:0|1
  Scene: (p: SceneProps) => React.ReactElement;
  stats: (e: MechanicsEvidence, st: State) => Stat[];
  legend: (e: MechanicsEvidence) => Legend[];
}

// 各模型的运动 px 尺度（物理秒 → 屏幕像素）

const MODELS: Record<string, ModelDef> = {
  incline: {
    id: "incline", label: "斜面", title: "斜面上的力与运动",
    question: "增大倾角 θ，滑块的加速度会怎样变化？",
    defaults: { theta: 30, mu: 0.2, muStatic: 0.25, mass: 2 },
    params: [
      { kind: "slider", key: "theta", label: "倾角 θ", min: 5, max: 60, step: 1, unit: "°", dec: 0 },
      { kind: "slider", key: "mu", label: "动摩擦因数 μ", min: 0, max: 0.6, step: 0.01, dec: 2 },
      { kind: "slider", key: "muStatic", label: "静摩擦因数 μs", min: 0, max: 0.8, step: 0.01, dec: 2 },
      { kind: "slider", key: "mass", label: "质量 m", min: 0.5, max: 5, step: 0.1, unit: " kg", dec: 1 },
    ],
    solve: (v) => solveIncline({ thetaDeg: v.theta, mu: v.mu, muStatic: v.muStatic, mass: v.mass }),
    canPlay: (e) => !!e.answer.sliding,
    // Initial display only; all subsequent motion comes from the physics engine.
    motion: () => ({ along: 80, v: 0, done: 0 }),
    Scene: InclineScene,
    stats: (e, st) => [
      { k: "加速度 a", v: e.answer.a.toFixed(2), u: "m/s²" },
      { k: "当前速度 v", v: st.v.toFixed(2), u: "m/s" },
      { k: "支持力 N", v: e.answer.N.toFixed(1), u: "N" },
      { k: "摩擦力 f", v: e.answer.f.toFixed(1), u: "N" },
    ],
    legend: (e) => [
      { name: "G", color: "#e0748c", val: `${e.answer.Gw.toFixed(1)} N` },
      { name: "N", color: "#6f5fe0", val: `${e.answer.N.toFixed(1)} N` },
      { name: "f", color: "#2fa88f", val: `${e.answer.f.toFixed(1)} N` },
    ],
  },
  pulley: {
    id: "pulley", label: "滑轮连接体", title: "连接体：桌面滑块与悬挂物",
    question: "增大悬挂物质量 mB，系统加速度会怎样变化？",
    defaults: { mA: 2, mB: 1, mu: 0.2 },
    params: [
      { kind: "slider", key: "mA", label: "滑块质量 m_A", min: 0.5, max: 5, step: 0.1, unit: " kg", dec: 1 },
      { kind: "slider", key: "mB", label: "悬挂质量 m_B", min: 0.5, max: 5, step: 0.1, unit: " kg", dec: 1 },
      { kind: "slider", key: "mu", label: "桌面摩擦 μ", min: 0, max: 0.6, step: 0.01, dec: 2 },
    ],
    solve: (v) => solvePulley({ mA: v.mA, mB: v.mB, mu: v.mu }),
    canPlay: (e) => !!e.answer.moving,
    motion: pulleyMotion,
    Scene: PulleyScene,
    stats: (e, st) => [
      { k: "加速度 a", v: e.answer.a.toFixed(2), u: "m/s²" },
      { k: "当前速度 v", v: st.v.toFixed(2), u: "m/s" },
      { k: "绳张力 T", v: e.answer.T.toFixed(1), u: "N" },
      { k: "摩擦力 f", v: e.answer.f.toFixed(1), u: "N" },
    ],
    legend: (e) => [
      { name: "T", color: "#6f5fe0", val: `${e.answer.T.toFixed(1)} N` },
      { name: "f", color: "#2fa88f", val: `${e.answer.f.toFixed(1)} N` },
      { name: "N", color: "#6f5fe0", val: `${e.answer.N.toFixed(1)} N` },
    ],
  },
  collision: {
    id: "collision", label: "小车碰撞", title: "小车碰撞与动量守恒",
    question: "弹性碰撞与完全非弹性碰撞，动能有什么不同？",
    defaults: { m1: 2, m2: 1, v0: 3, e: 1 },
    params: [
      { kind: "slider", key: "m1", label: "入射质量 m₁", min: 0.5, max: 5, step: 0.1, unit: " kg", dec: 1 },
      { kind: "slider", key: "m2", label: "被碰质量 m₂", min: 0.5, max: 5, step: 0.1, unit: " kg", dec: 1 },
      { kind: "slider", key: "v0", label: "入射速度 v₀", min: 1, max: 5, step: 0.1, unit: " m/s", dec: 1 },
      { kind: "choice", key: "e", label: "碰撞类型", options: [{ label: "弹性", value: 1 }, { label: "完全非弹性", value: 0 }] },
    ],
    solve: (v) => solveCollision({ m1: v.m1, m2: v.m2, v0: v.v0, e: v.e }),
    canPlay: (_e, v) => v.v0 > 0,
    motion: (_t, _e, v) => ({ x1: 180, x2: 520, v1: v.v0, v2: 0, collided: 0, done: 0 }),
    Scene: CollisionScene,
    stats: (e) => [
      { k: "理论碰后 v₁′", v: e.answer.v1.toFixed(2), u: "m/s" },
      { k: "理论碰后 v₂′", v: e.answer.v2.toFixed(2), u: "m/s" },
      { k: "理论动量 p", v: e.answer.pBefore.toFixed(1), u: "kg·m/s" },
      { k: "理论动能损失", v: e.answer.keLoss.toFixed(1), u: "J" },
    ],
    legend: (e) => [
      { name: "v₀", color: "#7b6cf6", val: `${e.scene.params.v0.toFixed(1)} m/s` },
      { name: "v₁′", color: "#7b6cf6", val: `${e.answer.v1.toFixed(2)} m/s` },
      { name: "v₂′", color: "#7b6cf6", val: `${e.answer.v2.toFixed(2)} m/s` },
    ],
  },
  spring: {
    id: "spring", label: "弹簧振子", title: "弹簧振子与机械能守恒",
    question: "动能和弹性势能如何相互转化？总量变不变？",
    defaults: { k: 50, mass: 0.5, amplitude: 0.1 },
    params: [
      { kind: "slider", key: "k", label: "劲度系数 k", min: 10, max: 200, step: 5, unit: " N/m", dec: 0 },
      { kind: "slider", key: "mass", label: "振子质量 m", min: 0.1, max: 2, step: 0.1, unit: " kg", dec: 1 },
      { kind: "slider", key: "amplitude", label: "振幅 A", min: 0.02, max: 0.2, step: 0.01, unit: " m", dec: 2 },
    ],
    solve: (v) => solveSpring({ k: v.k, mass: v.mass, amplitude: v.amplitude }),
    canPlay: () => true,
    motion: springMotion,
    Scene: SpringScene,
    stats: (_e, st) => [
      { k: "位移 x", v: st.x.toFixed(3), u: "m" },
      { k: "速度 v", v: st.v.toFixed(2), u: "m/s" },
      { k: "动能 Ek", v: st.Ek.toFixed(3), u: "J" },
      { k: "势能 Ep", v: st.Ep.toFixed(3), u: "J" },
    ],
    legend: (e) => [
      { name: "ω", color: "#7b6cf6", val: `${e.answer.omega.toFixed(1)} rad/s` },
      { name: "T", color: "#7b6cf6", val: `${e.answer.period.toFixed(2)} s` },
      { name: "E", color: "#2fa88f", val: `${e.answer.E.toFixed(3)} J` },
    ],
  },
};

const ORDER = ["incline", "pulley", "collision", "spring"];

export type { MechanicsRecord } from "../domain/experiment";
export type MechanicsHandle = { pause: () => void; openInclineGuidance: (misconception: InclineMisconception) => void };
export default function MechanicsLab({ appearance = "standalone", active = true, onRecord, onLearningEvent, initialExperiment, controlRef, onContextChange, onTargetedPractice }: {
  appearance?: "standalone" | "studio"; active?: boolean; onRecord?: (record: MechanicsRecord) => void;
  onLearningEvent?: (event: LearningEventInput) => void;
  onTargetedPractice?: (misconception: InclineMisconception) => void;
  initialExperiment?: ExperimentConditions; controlRef?: Ref<MechanicsHandle>; onContextChange?: (context: ExperimentContext) => void;
}) {
  const restored = initialExperiment && derivationRequestSchema.safeParse({ model: initialExperiment.model, parameters: initialExperiment.parameters });
  const [modelId, setModelId] = useState<string>(restored?.success ? restored.data.model : "incline");
  const [values, setValues] = useState<Values>(() => restored?.success ? restored.data.parameters : { ...MODELS.incline.defaults });
  const [running, setRunning] = useState(false);
  const [t, setT] = useState(0);
  const [showForces, setShowForces] = useState(true);
  const [showDerivation, setShowDerivation] = useState(false);
  const [chosen, setChosen] = useState<number | null>(() => initialExperiment?.prediction !== undefined && initialExperiment.prediction >= 0 && initialExperiment.prediction <= 3 ? initialExperiment.prediction : null);
  const [submitted, setSubmitted] = useState(false);
  const [learningMode, setLearningMode] = useState<"guided" | "free">("guided");
  const [fixedQuestions, setFixedQuestions] = useState<Record<string, Values>>({});
  const [changedParameters, setChangedParameters] = useState<string[]>([]);

  const [revealed, setRevealed] = useState(false);
  const [observed, setObserved] = useState(false);
  const [observation, setObservation] = useState<{ data: Observation; revision: number } | null>(null);
  const observationRevision = useRef(0);
  const observationId = useId();
  const derivationTarget = useRef<HTMLDivElement | null>(null);
  const [derivationFocus, setDerivationFocus] = useState(0);
  useEffect(() => {
    if (!derivationFocus) return;
    derivationTarget.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
    derivationTarget.current?.focus({ preventScroll: true });
  }, [derivationFocus]);
  const [notice, setNotice] = useState(initialExperiment ? "已恢复实验条件，请重新提交预测并释放。" : "");
  const [comparisons, setComparisons] = useState<{ model: string; slot: string; conditions: string; parameters: Values; time: string; stats: Stat[] }[]>([]);
  const comparisonRef = useRef<ComparisonHandle | null>(null);
  const [guidedMisconception, setGuidedMisconception] = useState<InclineMisconception | null>(null);
  const comparisonSection = useRef<HTMLDivElement | null>(null);
  const drafts = useRef(new Map<string, { values: Values; chosen: number | null; submitted: boolean }>());
  const sandboxRef = useRef<SandboxHandle | null>(null);
  const predictionRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [speed, setSpeed] = useState(1);
  const sceneRef = useRef<SceneHandle | null>(null);
  const simulationRef = useRef<Simulation | null>(null);
  const isSandbox = modelId === "sandbox";
  const model = MODELS[modelId] ?? MODELS.incline;
  const evidence = useMemo(() => model.solve(modelId === "sandbox" ? MODELS.incline.defaults : values), [model, modelId, values]);
  const comparisonTrials = useMemo(() => comparisons.filter(item => item.model === modelId).sort((a,b) => a.slot.localeCompare(b.slot)).map(item => ({ slot: item.slot, parameters: item.parameters, evidence: model.solve(item.parameters) })), [comparisons, modelId, model]);
  const stateRef = useRef({ model, values, running: running && active, speed, evidence });
  useEffect(() => { stateRef.current = { model, values, running: running && active, speed, evidence }; });
  const tRef = useRef(0);
  useEffect(() => { onContextChange?.({ model: modelId, title: modelId === "sandbox" ? "自由搭建" : model.title, parameters: values }); }, [modelId, model.title, values, onContextChange]);
  function pause() {
    comparisonRef.current?.pause();
    stateRef.current.running = false; setRunning(false); sandboxRef.current?.pause();
    if ((simulationRef.current?.read().time ?? tRef.current) > 0) setObserved(true);
    if (simulationRef.current) { const current = simulationRef.current.read(); setSnapshot(current); sceneRef.current?.publish(current, simulationRef.current.readTrail()); }
    else { setT(tRef.current); }
  }
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let accumulator = 0;
    let lastPublish = 0;
    let active: Simulation | null = null;
    let previous: Snapshot = {};
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { model: m, values: vals, running: run, speed: rate, evidence: solved } = stateRef.current;
      if (run) {
        if (m.id === "incline" || m.id === "collision") {
          simulationRef.current ??= createSimulation(m.id, vals);
          if (active !== simulationRef.current) { active = simulationRef.current; previous = active.read(); accumulator = 0; }
          accumulator += dt * rate;
          let st = simulationRef.current.read();
          while (accumulator >= FIXED_STEP && !st.done) {
            previous = st;
            st = simulationRef.current.step();
            accumulator -= FIXED_STEP;
          }
          sceneRef.current?.publish(interpolateSnapshot(previous, st, accumulator / FIXED_STEP), simulationRef.current.readTrail());
          if (now - lastPublish >= 100 || st.done) { setSnapshot(st); lastPublish = now; }
          if (st.done) { setRunning(false); setObserved(true); accumulator = 0; }
        } else {
          tRef.current += dt * rate;
          const st = m.motion(tRef.current, solved, vals);
          sceneRef.current?.publish(st);
          if (now - lastPublish >= 100 || st.done) { setT(tRef.current); lastPublish = now; }
          if (st.done) { setRunning(false); setObserved(true); }
        }
      } else { accumulator = 0; previous = simulationRef.current?.read() ?? {}; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); simulationRef.current?.dispose(); simulationRef.current = null; };
  }, []);

  function reset() {
    setGuidedMisconception(null);
    setObservation(null);
    setObserved(false);
    stateRef.current.running = false;
    comparisonRef.current?.pause();
    simulationRef.current?.dispose(); simulationRef.current = null;
    sceneRef.current?.publish(null);
    setSnapshot(null); tRef.current = 0; setT(0); setRunning(false);
  }

  function switchModel(id: string) {
    if (id === modelId) return;
    drafts.current.set(modelId, { values: { ...values }, chosen, submitted });
    reset();
    setModelId(id);
    setChangedParameters([]);
    const draft = drafts.current.get(id);
    if (id !== "sandbox") setValues(draft?.values ?? { ...MODELS[id].defaults });
    setObserved(false); setRevealed(false); setChosen(draft?.chosen ?? null); setSubmitted(draft?.submitted ?? false);
    setNotice(draft ? "已恢复该模型的参数和预测；运动从初态开始。" : "");
    tRef.current = 0; setT(0); setRunning(false); setShowDerivation(false);
  }

  useImperativeHandle(controlRef, () => ({
    pause,
    openInclineGuidance(misconception) {
      pause();
      switchModel("incline");
      setGuidedMisconception(misconception);
    },
  }));

  const predict = getPrediction(modelId, evidence);
  const wrongPrediction = submitted && chosen !== null && !!predict && !predict.options[chosen]?.correct;
  const predictedMisconception = wrongPrediction && chosen !== null ? predict?.options[chosen]?.misconceptionId : undefined;
  const inclineMisconception = isInclineMisconception(predictedMisconception) ? predictedMisconception : null;
  const inclineRecommendation = inclineMisconception ? getInclineGuidance(inclineMisconception) : null;
  const predictionRemedy = wrongPrediction && chosen !== null ? predict?.options[chosen]?.remedy : undefined;
  const compactDiagramViewBox = wrongPrediction
    ? modelId === "incline"
      ? (() => {
        const diagram = inclineDiagram(values.theta, evidence.answer.Gw, evidence.answer.N, evidence.answer.f);
        const height = Number(diagram.viewBox.split(" ")[3]);
        return `80 45 660 ${Math.max(300, height - 45)}`;
      })()
      : modelId === "pulley" ? "80 130 660 440"
        : modelId === "collision" ? "45 175 800 280"
          : "100 125 620 265"
    : undefined;
  const correctMotionAnalysis = modelId === "incline"
    ? evidence.answer.sliding ? `静摩擦不足以平衡沿斜面向下的重力分力，合力沿斜面向下，因此滑块加速下滑（a = ${evidence.answer.a.toFixed(2)} m/s²）。` : "静摩擦力平衡沿斜面向下的重力分力，合力为零；从静止释放后滑块保持静止。"
    : modelId === "pulley"
      ? evidence.answer.moving ? "悬挂物向下加速，合力向下，所以 mB·g − T = mB·a > 0，张力小于悬挂物重力。" : "系统从静止释放后保持静止，悬挂物受力平衡，因此绳张力等于其重力。"
      : modelId === "collision"
        ? values.e === 1 ? "这是弹性碰撞，碰撞前后总动量和总动能均守恒；碰撞后小车分开运动。" : "这是完全非弹性碰撞，两车碰后粘在一起继续运动；总动量守恒，但部分动能转化为内能和形变能。"
        : "振子经过平衡位置时，弹性势能为零，动能最大；继续运动时动能与弹性势能周期性转化，理想情况下总机械能保持不变。";
  const needPredict = learningMode === "guided" && !!predict && !submitted;

  function applyRemedy(preset?: Values) {
    applyConditions({ ...values, ...preset });
    setNotice("已应用对照条件，请重新预测并释放实验。");
  }

  function play() {
    if (needPredict) return;
    if (!running) setObservation(null);
    comparisonRef.current?.pause();
    const e = model.solve(values);
    if (!model.canPlay(e, values)) { reset(); setObserved(true); setNotice(modelId === "incline" ? "已释放，滑块保持静止：静摩擦足以平衡沿斜面重力。可查看受力与解析。" : "已释放，系统保持静止：桌面摩擦足以平衡悬挂物的牵引。可查看受力与解析。"); return; }
    if (!running) {
      // 若已跑到终点，重新释放时从头开始
      const st = simulationRef.current?.read() ?? model.motion(tRef.current, e, values);
      if (st.done) reset();
    }
    if (running) {
      setObserved((simulationRef.current?.read().time ?? tRef.current) > 0);
      if (simulationRef.current) { const st = simulationRef.current.read(); setSnapshot(st); sceneRef.current?.publish(st, simulationRef.current.readTrail()); }
      else { setT(tRef.current); sceneRef.current?.publish(model.motion(tRef.current, evidence, values)); }
    }
    setRunning((x) => !x);
  }

  const usesPhysics = modelId === "incline" || modelId === "collision";
  const state = usesPhysics && snapshot ? snapshot : model.motion(t, evidence, values);
  const canPlay = model.canPlay(evidence, values);
  const elapsed = snapshot?.time ?? t;
  const playLabel = running ? "⏸ 暂停" : state.done && canPlay ? "▶ 重播" : elapsed > 0 ? "▶ 继续" : "▶ 释放";
  const Scene = model.Scene;
  function revealPrediction() {
    if (revealed || !submitted || chosen === null || !predict) return;
    const option = predict.options[chosen];
    if (!option) return;
    setRevealed(true);
    onLearningEvent?.({
      type: "prediction.revealed",
      knowledgeId: `${modelId}.prediction`,
      outcome: option.correct ? "correct" : "incorrect",
      misconceptionId: option.correct ? undefined : option.misconceptionId ?? `${modelId}.option-${chosen}`,
      misconceptionLabel: option.correct ? undefined : option.misconception,
    });
  }
  function showObservation() {
    pause();
    const measured = simulationRef.current?.read() ?? model.motion(tRef.current, evidence, values);
    revealPrediction();
    setRevealed(true);
    setObservation({ data: { evidence, parameters: { ...values }, state: { ...measured }, time: measured.time ?? tRef.current }, revision: ++observationRevision.current });
  }
  function openFullDerivation() {
    pause(); setShowDerivation(true); setDerivationFocus(previous => previous + 1);
  }
  function recordSnapshot() {
    const parameters = model.params.map(parameter => `${parameter.label}=${values[parameter.key]}${parameter.kind === "slider" ? parameter.unit ?? "" : ""}`).join("，");
    onRecord?.({ name: `${model.label} · ${model.params.filter(p => p.key !== "muStatic").map(p => p.label + "=" + values[p.key] + (p.kind === "slider" ? p.unit ?? "" : "")).join(" · ")}`, mechanics: { model: modelId as ExperimentConditions["model"], parameters: { ...values }, prediction: chosen ?? undefined }, measured: simulationRef.current?.read() ?? model.motion(tRef.current, evidence, values), detail: `${parameters}；${submitted ? "已提交预测" : learningMode === "free" ? "自由探索" : "待预测"}；实验时间 ${(simulationRef.current?.read().time ?? tRef.current).toFixed(3)} s` });
  }
  function singleStep() {
    comparisonRef.current?.pause();
    if (!usesPhysics || needPredict || running) return;
    setObservation(null);
    if (simulationRef.current?.read().done) reset();
    simulationRef.current ??= createSimulation(modelId as "incline" | "collision", values);
    const st = simulationRef.current.step();
    setSnapshot(st); sceneRef.current?.publish(st, simulationRef.current.readTrail()); setObserved(st.time > 0);
  }
  function applyConditions(next: Values) {
    setChangedParameters(Object.keys(next).filter(key => next[key] !== values[key]));
    setValues({ ...next });
    reset(); setObserved(false); setRevealed(false); setSubmitted(false); setChosen(null);
    setNotice((learningMode === "guided" ? "条件已更新，动画已回到初态；请重新预测后播放。" : "条件已更新，已重置，等待释放；可以直接播放。") + (comparisons.some(item => item.model === modelId) ? "已保存的 A/B 组保持原条件，重新保存后才会更新对比。" : ""));
  }
  function updateParameter(key: string, value: number) {
    if (values[key] === value) return;
    const next = { ...values, [key]: value };
    if (modelId === "incline") {
      if (key === "mu") next.muStatic = Math.max(next.muStatic, value);
      if (key === "muStatic") next.mu = Math.min(next.mu, value);
    }
    applyConditions(next);
  }
  function compare(slot: string) {
    pause();
    const current = simulationRef.current?.read() ?? model.motion(tRef.current, evidence, values);
    setComparisons(previous => [...previous.filter(item => item.model !== modelId || item.slot !== slot), {
      model: modelId, slot, parameters: { ...values }, conditions: model.params.map(p => p.label + "=" + values[p.key]).join("，"),
      time: (current.time ?? tRef.current).toFixed(3), stats: model.stats(evidence, current),
    }]);
    setNotice("已保存对照" + slot + "；两组均保存后，可查看下方双动画同步对比。");
  }
  function copyComparison() {
    const source = comparisons.find(item => item.model === modelId && item.slot === "A");
    if (!source) return;
    applyConditions(source.parameters);
    setComparisons(previous => [...previous.filter(item => item.model !== modelId || item.slot !== "B"), { ...source, slot: "B", parameters: { ...source.parameters } }]);
    setNotice("已复制 A 为 B，并载入 A 的条件。调整一个参数后点击“保存为对照 B”，即可比较该条件的影响。");
  }
  function removeComparison(slot?: string) {
    comparisonRef.current?.pause();
    setComparisons(previous => previous.filter(item => item.model !== modelId || (slot !== undefined && item.slot !== slot)));
    setNotice(slot ? `已移除对照 ${slot}，当前实验参数保留。` : "已清空当前模型的对比组，当前实验参数保留。");
  }

  return (
    <div className={`mmlab${appearance === "studio" ? " mmlab-studio" : ""}`}>
      <style>{`
        .mmlab{ position:relative; display:flex; flex-direction:column; gap:18px; padding:26px; border-radius:28px; color:#2c2b3b;
          background:
            radial-gradient(45% 40% at 18% 10%, rgba(236,196,235,.5), transparent 70%),
            radial-gradient(40% 40% at 82% 18%, rgba(196,220,245,.45), transparent 70%),
            radial-gradient(50% 45% at 60% 96%, rgba(206,238,224,.4), transparent 70%), #efeaf9;
          font-family:Inter,"SF Pro Display","PingFang SC","Microsoft YaHei",system-ui,sans-serif; }
        .mmlab *{ box-sizing:border-box; }
        .mmlab-notice{ padding:10px 14px; border-radius:10px; background:#eff6ff; color:#365d88; font-size:12px; }
        .mmlab-section-title{ margin:20px 0 10px; font-size:13px; font-weight:600; }
        .mmlab-comparisons{ margin-top:14px; font-size:12px; overflow-x:auto; }
        .mmlab-comparisons table{ width:100%; border-collapse:collapse; margin-top:8px; }
        .mmlab-comparisons th,.mmlab-comparisons td{ padding:8px; border:1px solid #e5e5ea; text-align:left; overflow-wrap:anywhere; }
        .mmlab-head{ display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; }
        .mmlab-eyebrow{ font-size:11px; letter-spacing:.22em; text-transform:uppercase; color:#b0aec2; }
        .mmlab-tabs{ display:inline-flex; padding:4px; gap:4px; background:rgba(255,255,255,.55); border:1px solid rgba(120,110,180,.14);
          border-radius:14px; box-shadow:0 6px 16px rgba(120,110,180,.12); flex-wrap:wrap; }
        .mmlab-tab{ border:none; background:transparent; padding:8px 14px; border-radius:10px; font-size:13px; font-weight:600; color:#83829a;
          cursor:pointer; transition:all .25s cubic-bezier(.22,1,.36,1); }
        .mmlab-tab:hover{ color:#5b4bd0; }
        .mmlab-tab.active{ background:#fff; color:#5b4bd0; box-shadow:0 4px 12px rgba(123,108,246,.22); }
        .mmlab-body{ display:flex; flex-wrap:wrap; gap:20px; align-items:flex-start; }
        .mmlab-card{ background:rgba(255,255,255,.6); backdrop-filter:blur(22px) saturate(150%); border:1px solid rgba(120,110,180,.14);
          border-radius:24px; box-shadow:0 24px 60px rgba(120,110,180,.2); position:relative; overflow:hidden; }
        .mmlab-card::before{ content:""; position:absolute; inset:0; border-radius:24px; pointer-events:none;
          background:linear-gradient(180deg,rgba(255,255,255,.9),transparent 22%); opacity:.7; }
        .mmlab-stage{ --diagram-offset:16px; flex:1 1 460px; min-width:0; padding:10px; position:sticky; top:var(--diagram-offset); display:flex; flex-direction:column; max-height:calc(100dvh - var(--diagram-offset) - 16px); }
        .mmlab-canvas{ position:relative; width:100%; height:clamp(300px,45vh,420px); min-height:240px; flex:0 1 auto; }
        .mmlab-body-comparison{ display:grid; grid-template-columns:minmax(0,1fr); align-items:stretch; }
        .mmlab-body-comparison>.mmlab-stage{ position:relative; top:auto; max-height:none; width:100%; }
        .mmlab-body-comparison>.mmlab-panel{ width:100%; min-width:0; }
        .mmlab-canvas-comparison{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; overflow:hidden; }
        .mmlab-canvas-comparison>.mmlab-correct-motion,.mmlab-canvas-comparison>.mmlab-wrong-prediction-motion{ position:relative; width:100%; height:100%; min-width:0; min-height:0; box-sizing:border-box; }
        .mmlab-correct-motion{ overflow:hidden; border-radius:10px; }
        .mmlab-correct-motion>.mmlab-scene-layout{ width:100%; height:100%; }
        .mmlab-scene-layout[data-compact="true"]{ gap:0; }
        .mmlab-scene-layout[data-compact="true"] .mmlab-scene-viewport{ flex:1; min-height:0; }
        .mmlab-motion-side-label{ position:absolute; z-index:2; top:8px; left:8px; max-width:calc(100% - 16px); padding:5px 8px; border:1px solid #dce8f5; border-radius:8px; background:rgba(255,255,255,.9); color:#365d88; font-size:11px; pointer-events:none; }
        .mmlab-prediction-analysis{ flex:none; }
        @media(max-width:640px){ .mmlab-canvas-comparison{ gap:5px; height:clamp(320px,55vh,460px); } .mmlab-motion-side-label{ top:5px; left:5px; font-size:9px; padding:4px 6px; } }
        .mmlab-transport{ padding:0 10px 10px; flex:none; }
        .mmlab-transport .mmlab-btns{ margin-top:8px; }
        .mmlab-scene-layout{ height:100%; display:flex; flex-direction:column; gap:8px; }
        .mmlab-motion-notice{ display:flex; align-items:center; gap:8px; align-self:flex-start; max-width:calc(100% - 20px); margin:8px 10px 0; padding:8px 10px; border:1px solid #dce8f5; border-left:3px solid #427dbd; border-radius:8px; background:#eff6ff; color:#365d88; font-size:12px; line-height:1.5; flex:none; }
        .mmlab-motion-notice i{ width:6px; height:6px; flex:none; border-radius:50%; background:#427dbd; }
        .mmlab-motion-notice.is-idle,.mmlab-motion-notice.is-paused,.mmlab-motion-notice.is-ended{ background:#f5f6f8; border-color:#e1e4e9; color:#515866; }
        .mmlab-motion-notice.is-stationary{ background:#f0f8f4; border-color:#cde6d9; color:#28745b; }
        .mmlab-scene-viewport{ flex:1; min-height:0; }
        .mmlab-scene-viewport .mmlab-vector-label,.mmlab-scene-viewport .mmlab-scene-label{ font-size:var(--diagram-label-size,15px); }
        .mmlab-scene-metrics{ display:flex; flex-wrap:wrap; gap:6px; padding:8px 10px 0; flex:none; }
        .mmlab-scene-metric{ font-size:12px; color:#414654; background:rgba(255,255,255,.92); padding:5px 8px; border:1px solid #e3e6ed; border-radius:6px; font-variant-numeric:tabular-nums; }
        .mmlab-scene-metric b{ font-weight:600; }
        .mmlab-scene-caption{ margin:0; padding:0 10px 8px; flex:none; font-size:11px; color:#515866; line-height:1.5; }
        .mmlab-scene-energy{ flex:none; font-size:12px; padding:0 12px; color:#414654; }
        .mmlab-scene-energy>div{ display:grid; grid-template-columns:32px minmax(0,1fr) 70px; align-items:center; gap:8px; margin:4px 0; }
        .mmlab-scene-energy p{ margin:5px 0; font-size:11px; }
        .mmlab-energy-track{ height:7px; border-radius:4px; background:#e5e7ef; overflow:hidden; }
        .mmlab-energy-track i{ display:block; height:100%; }
        @media(max-width:600px){ .mmlab-vector-label,.mmlab-scene-label{ display:none; } .mmlab-scene-metric{ font-size:12px; padding:4px 6px; } }
        @media(max-height:650px){ .mmlab-stage{ position:relative; top:auto; max-height:none; } }

        .mmlab-stage-footer{ padding:8px 12px 12px; min-height:40px; max-height:190px; overflow-y:auto; flex:0 1 auto; }
        .mmlab-end{ position:relative; margin:0 0 8px; padding:10px; border-radius:12px; background:rgba(255,255,255,.92); text-align:center; font-size:12px; color:#5b4bd0; }
        .mmlab-stage svg{ width:100%; height:100%; display:block; }
        .mmlab-panel{ flex:0 0 356px; min-width:0; padding:26px 24px; }
        .mmlab-legend{ position:relative; display:flex; gap:8px; flex-wrap:wrap; }
        .mmlab-chip{ display:inline-flex; align-items:center; gap:7px; font-size:11.5px; padding:6px 11px; border-radius:999px;
          background:rgba(255,255,255,.72); border:1px solid rgba(120,110,180,.14); color:#5b5a6b; box-shadow:0 4px 12px rgba(120,110,180,.1); }
        .mmlab-chip i{ width:8px; height:8px; border-radius:50%; }
        .mmlab-chip b{ font-variant-numeric:tabular-nums; color:#2c2b3b; }
        .mmlab-title{ font-size:22px; font-weight:600; letter-spacing:-.02em; }
        .mmlab-question{ font-size:13px; color:#5b4bd0; margin:8px 0 16px; padding:10px 12px; border-radius:12px;
          background:rgba(123,108,246,.08); border:1px solid rgba(123,108,246,.16); line-height:1.5; }
        .mmlab-question span{ display:block; font-size:10px; letter-spacing:.16em; text-transform:uppercase; color:#b0aec2; margin-bottom:3px; }
        .mmlab-field{ margin:13px 0; }
        .mmlab-field .lab{ display:flex; justify-content:space-between; align-items:baseline; font-size:12.5px; color:#83829a; margin-bottom:8px; }
        .mmlab-field .lab b{ color:#2c2b3b; font-weight:600; font-variant-numeric:tabular-nums; font-size:14px; }
        .mmlab-field input[type=range]{ -webkit-appearance:none; appearance:none; width:100%; height:5px; border-radius:5px;
          background:rgba(120,110,180,.16); outline:none; cursor:pointer; }
        .mmlab-field input[type=range]::-webkit-slider-thumb{ -webkit-appearance:none; width:17px; height:17px; border-radius:50%;
          background:#fff; box-shadow:0 2px 6px rgba(120,110,180,.35), 0 0 0 4px rgba(123,108,246,.12); transition:transform .2s; }
        .mmlab-field input[type=range]:hover::-webkit-slider-thumb{ transform:scale(1.12); }
        .mmlab-field input[type=range]:focus-visible{ outline:2px solid rgba(123,108,246,.5); outline-offset:3px; }
        .mmlab-seg{ display:flex; gap:6px; }
        .mmlab-seg button{ flex:1; padding:9px; border-radius:11px; border:1px solid rgba(120,110,180,.16); background:rgba(255,255,255,.5);
          font-size:12.5px; font-weight:600; color:#83829a; cursor:pointer; transition:.2s; }
        .mmlab-seg button.on{ background:#7b6cf6; color:#fff; border-color:#7b6cf6; }
        .mmlab-stats{ display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:18px 0 4px; }
        .mmlab-stat{ position:relative; background:rgba(255,255,255,.55); border:1px solid rgba(120,110,180,.12); border-radius:18px; padding:15px 16px 13px;
          transition:transform .3s cubic-bezier(.22,1,.36,1), box-shadow .3s; }
        .mmlab-stat::before{ content:""; position:absolute; left:16px; top:0; width:22px; height:3px; border-radius:0 0 3px 3px;
          background:linear-gradient(90deg,#7b6cf6,#a99cf0); opacity:.8; }
        .mmlab-stat:hover{ transform:translateY(-2px); box-shadow:0 12px 26px rgba(120,110,180,.16); }
        .mmlab-stat .k{ font-size:11px; color:#83829a; margin-top:4px; }
        .mmlab-stat .v{ font-size:29px; font-weight:300; font-variant-numeric:tabular-nums; margin-top:5px; letter-spacing:-.02em; color:#2c2b3b; }
        .mmlab-stat .v small{ font-size:12px; font-weight:500; color:#83829a; margin-left:3px; }
        .mmlab-pill{ display:inline-flex; align-items:center; gap:8px; margin:14px 0 4px; font-size:12.5px; padding:9px 14px; border-radius:999px;
          background:rgba(123,108,246,.12); border:1px solid rgba(123,108,246,.3); color:#5b4bd0; transition:.4s; }
        .mmlab-pill.locked{ background:rgba(214,158,80,.14); border-color:rgba(214,158,80,.3); color:#a9762e; }
        .mmlab-pill .dot{ width:7px; height:7px; border-radius:50%; background:#7b6cf6; }
        .mmlab-pill.locked .dot{ background:#d69e50; }
        .mmlab-switch{ display:flex; align-items:center; gap:10px; margin:14px 0 2px; font-size:12.5px; color:#83829a; cursor:pointer; user-select:none; }
        .mmlab-switch .track{ width:38px; height:22px; border-radius:999px; background:rgba(120,110,180,.18); position:relative; transition:.3s; }
        .mmlab-switch .track::after{ content:""; position:absolute; top:3px; left:3px; width:16px; height:16px; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.2); transition:.3s; }
        .mmlab-switch.on .track{ background:#7b6cf6; } .mmlab-switch.on .track::after{ transform:translateX(16px); }
        .mmlab-btns{ display:flex; gap:10px; margin-top:18px; }
        .mmlab-btn{ flex:1; padding:13px; border-radius:14px; font-size:13.5px; font-weight:600; cursor:pointer; border:1px solid rgba(120,110,180,.14);
          background:rgba(255,255,255,.6); color:#2c2b3b; transition:transform .2s, background .2s, box-shadow .2s; }
        .mmlab-btn:hover{ transform:translateY(-2px); background:rgba(255,255,255,.9); }
        .mmlab-btn:focus-visible{ outline:2px solid rgba(123,108,246,.5); outline-offset:2px; }
        .mmlab-btn.primary{ border:none; color:#fff; background:#7b6cf6; box-shadow:0 10px 24px rgba(123,108,246,.32); }
        .mmlab-derive{ margin-top:16px; font-size:12.5px; }
        .mmlab-derive ol{ margin:10px 0 0; padding-left:18px; color:#83829a; line-height:1.7; }
        .mmlab-derive code{ font-family:ui-monospace,SFMono-Regular,Menlo,monospace; color:#2c2b3b; }
        .mmlab-predict{ margin:4px 0 18px; padding:14px; border-radius:16px; background:rgba(255,255,255,.5); border:1px solid rgba(120,110,180,.14); }
        .mmlab-predict-q{ font-size:13px; font-weight:600; color:#2c2b3b; margin-bottom:10px; line-height:1.5; }
        .mmlab-predict-opts{ display:flex; flex-direction:column; gap:7px; }
        .mmlab-popt{ text-align:left; padding:10px 12px; border-radius:11px; font-size:12.5px; cursor:pointer; border:1px solid rgba(120,110,180,.16);
          background:rgba(255,255,255,.55); color:#3a3a4a; transition:.2s; }
        .mmlab-popt:hover:not(:disabled){ border-color:rgba(123,108,246,.4); }
        .mmlab-popt.chosen{ border-color:#7b6cf6; background:rgba(123,108,246,.1); }
        .mmlab-popt.right{ border-color:#2fa88f; background:rgba(47,168,143,.12); color:#1f7a63; }
        .mmlab-popt.wrong{ border-color:#e0748c; background:rgba(224,116,140,.1); color:#b0475f; }
        .mmlab-popt:disabled{ cursor:default; }
        .mmlab-predict-fb{ margin-top:10px; font-size:12.5px; line-height:1.5; }
        .mmlab-predict-fb .ok{ color:#1f7a63; }
        .mmlab-predict-fb .bad{ color:#b0475f; }
        .mmlab-link{ background:none; border:none; color:#7b6cf6; font-size:12px; cursor:pointer; margin-top:8px; padding:0; text-decoration:underline; }
        .mmlab-btn:disabled{ opacity:.5; cursor:not-allowed; transform:none; }
        .mmlab-predict-hint{ margin-top:10px; font-size:11.5px; color:#a9762e; }
        @media (max-width:900px){ .mmlab-stage{ position:relative; top:auto; flex-basis:100%; max-height:none; } .mmlab-stage-footer{ max-height:none; } .mmlab-panel{ flex:1 1 100%; } }
        @media (max-width:480px){ .mmlab{ padding:14px; } .mmlab-panel{ padding:18px 14px; } .mmlab-btns{ flex-wrap:wrap; } .mmlab-btn{ padding:10px; } }
      `}</style>

      <div className="mmlab-head">
        <div className="mmlab-tabs" role="tablist" aria-label="力学模型">
          {ORDER.map((id) => (
            <button key={id} role="tab" aria-selected={id === modelId}
              className={`mmlab-tab${id === modelId ? " active" : ""}`} onClick={() => switchModel(id)}>
              {MODELS[id].label}
            </button>
          ))}
          <button role="tab" aria-selected={isSandbox}
            className={`mmlab-tab${isSandbox ? " active" : ""}`} onClick={() => switchModel("sandbox")}>
            自由搭建
          </button>
        </div>
        <div className="mmlab-eyebrow">MechanicsTutor</div>
      </div>

      {notice && <p className="mmlab-notice" role="status">{notice}</p>}
      {isSandbox ? (
        <div className="mmlab-card" style={{ padding: 18 }}><SandboxLab appearance={appearance} active={active} controlRef={sandboxRef} /></div>
      ) : (
      <div className={`mmlab-body${wrongPrediction ? " mmlab-body-comparison" : ""}`}>
        <div className="mmlab-card mmlab-stage">
          <div className="mmlab-transport" aria-label="实验播放控制">
          <div className="mmlab-btns">
            <button className="mmlab-btn primary" onClick={play} disabled={needPredict}>{playLabel}</button>
            <button className="mmlab-btn" onClick={() => { reset(); setNotice("已重新实验，保留当前参数与预测。"); }}>↺ 重置 / 重新实验</button>
          </div>
          <div className="mmlab-btns">
            {usesPhysics && <button className="mmlab-btn" disabled={needPredict || running || !canPlay} onClick={singleStep}>单步 1/120 s</button>}
            <label className="mmlab-btn">播放速度 <select aria-label="播放速度" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
              <option value={1}>1×</option><option value={0.5}>0.5×</option><option value={0.25}>0.25×</option>
            </select></label>
          </div>
          {needPredict && <button className="mmlab-link" onClick={() => { predictionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); predictionRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true }); }}>去完成预测 →</button>}
          </div>
          <div className={`mmlab-canvas${wrongPrediction ? " mmlab-canvas-comparison" : ""}`} aria-label={wrongPrediction ? "正确运动与错误预测动画对比" : undefined}>
              {wrongPrediction && <div className="mmlab-correct-motion"><strong className="mmlab-motion-side-label">正确运动 · 当前物理模型</strong><AnimatedScene ref={sceneRef} Scene={Scene} evidence={evidence} values={values} state={state} showForces={showForces} showReference={revealed} diagramViewBox={compactDiagramViewBox} playing={running && active} elapsed={snapshot?.time ?? t} observed={observed} compact /></div>}
              {!wrongPrediction && <AnimatedScene ref={sceneRef} Scene={Scene} evidence={evidence} values={values} state={state} showForces={showForces} showReference={revealed} playing={running && active} elapsed={snapshot?.time ?? t} observed={observed} />}
              {wrongPrediction && predict && chosen !== null && <WrongPredictionMotion Scene={Scene} evidence={evidence} values={values} prompt={predict.question} selectedAnswer={predict.options[chosen]?.label ?? ""} diagramViewBox={compactDiagramViewBox} active={active}/>}
          </div>
          <div className="mmlab-stage-footer">
            {wrongPrediction && <div className="mmlab-prediction-analysis"><strong>正确运动分析</strong><p>{correctMotionAnalysis}</p></div>}
            {inclineMisconception && inclineRecommendation && <div className="mmlab-prediction-analysis" role="status">
              <strong>下一步推荐 · {inclineRecommendation.title}</strong>
              <p>{inclineRecommendation.hint}</p>
              <button className="mmlab-btn" onClick={() => {
                pause();
                revealPrediction();
                setGuidedMisconception(inclineMisconception);
              }}>{inclineRecommendation.title}</button>
            </div>}
            {predictionRemedy && <div className="mmlab-prediction-analysis" role="status">
              <strong>下一步推荐</strong>
              <button className="mmlab-btn" onClick={() => {
                revealPrediction();
                applyRemedy(predictionRemedy.preset);
              }}>{predictionRemedy.label}</button>
            </div>}
            {state.done > 0 && canPlay && <div className="mmlab-end" role="status">{modelId === "spring" ? "已完成三个周期 · 可重播观察" : "到达测量边界 · 演示结束，末速度保留（并非撞停）"}</div>}
          <p style={{ fontSize: 11, color: "#83829a", marginBottom: 8 }}>受力箭头在同一画面中按统一比例显示；跨条件比较请以数值为准。</p>
          <div className="mmlab-legend">
            {model.legend(evidence).filter(l => modelId !== "collision" || revealed || l.name === "v₀").map((l, i) => (
              <span key={i} className="mmlab-chip"><i style={{ background: l.color }} />{l.name} <b>{l.val}</b></span>
            ))}
          </div>
          {onRecord && <button className="mmlab-link" onClick={recordSnapshot}>保存实验快照</button>}
          <div className="mmlab-btns"><button className="mmlab-btn" onClick={() => compare("A")}>保存为对照 A</button><button className="mmlab-btn" onClick={() => compare("B")}>保存为对照 B</button></div>
          {comparisonTrials.length > 0 && <div className="mmlab-comparison-manage">{comparisons.some(item => item.model === modelId && item.slot === "A") && <button className="mmlab-link" onClick={copyComparison}>复制 A 为 B</button>}{comparisonTrials.map(trial => <button key={trial.slot} className="mmlab-link" onClick={() => removeComparison(trial.slot)}>移除 {trial.slot}</button>)}<button className="mmlab-link" onClick={() => removeComparison()}>清空对比组</button></div>}
          {comparisonTrials.length === 2 && <button className="mmlab-btn" onClick={() => comparisonSection.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>查看双动画对比 ↓</button>}
          {comparisons.some(item => item.model === modelId) && <div className="mmlab-comparisons"><strong>对照实验</strong><p>实时读数请在相近实验时刻比较。</p><table><thead><tr><th>项目</th>{comparisons.filter(item => item.model === modelId).sort((a,b) => a.slot.localeCompare(b.slot)).map(item => <th key={item.slot}>实验 {item.slot}</th>)}</tr></thead><tbody>
            <tr><th>条件</th>{comparisons.filter(item => item.model === modelId).sort((a,b) => a.slot.localeCompare(b.slot)).map(item => <td key={item.slot}>{item.conditions}</td>)}</tr>
            <tr><th>时刻</th>{comparisons.filter(item => item.model === modelId).sort((a,b) => a.slot.localeCompare(b.slot)).map(item => <td key={item.slot}>{item.time} s</td>)}</tr>
            {model.stats(evidence, state).map((stat, index) => <tr key={stat.k}><th>{stat.k}</th>{comparisons.filter(item => item.model === modelId).sort((a,b) => a.slot.localeCompare(b.slot)).map(item => <td key={item.slot}>{item.stats[index]?.v} {item.stats[index]?.u}</td>)}</tr>)}
          </tbody></table></div>}
          </div>
        </div>

        <div className="mmlab-card mmlab-panel">
          <div className="mmlab-title">{model.title}</div>
          <div className="mmlab-learning-mode" role="group" aria-label="实验模式">
            {([['guided', '引导学习'], ['free', '自由探索']] as const).map(([mode, label]) => <button key={mode} aria-pressed={learningMode === mode} onClick={() => { if (mode === learningMode) return; pause(); setLearningMode(mode); setNotice(mode === "free" ? "自由探索：调参后可直接播放，预测为可选项。" : "引导学习：先提交当前条件下的预测，再释放验证。"); }}>{label}</button>)}
          </div>
          <p className="mmlab-mode-hint">{learningMode === "guided" ? "先预测 → 释放观察 → 揭晓解释" : "调参 → 直接播放 → 对比发现；也可以自选预测"}</p>
          <ExperimentQuestion model={modelId} fields={model.params.map(p => {
            const questionValues = fixedQuestions[modelId] ?? values;
            const format = (v: number) => p.kind === "slider" ? v.toFixed(p.dec) + (p.unit ?? "") : p.options.find(o => o.value === v)!.label;
            return { key: p.key, label: p.label, text: format(questionValues[p.key]), currentText: format(values[p.key]) };
          })} changed={changedParameters} fixed={!!fixedQuestions[modelId]}
            deviated={!!fixedQuestions[modelId] && model.params.some(p => fixedQuestions[modelId][p.key] !== values[p.key])}
            onFix={() => { setFixedQuestions(previous => ({ ...previous, [modelId]: { ...values } })); setChangedParameters([]); }}
            onFollow={() => { setFixedQuestions(previous => { const next = { ...previous }; delete next[modelId]; return next; }); setChangedParameters([]); }}
            onRestore={() => applyConditions(fixedQuestions[modelId])} />
          <details className="mmlab-extra"><summary>拓展思考</summary><p>{model.question}</p></details>

          {predict && (
            <details className="mmlab-prediction-fold" key={learningMode} open={learningMode === "guided"}>
            <summary>{learningMode === "free" ? "可选：先做一次预测" : "当前条件预测"}</summary>
            <div className="mmlab-predict" ref={predictionRef} tabIndex={-1}>
              <div className="mmlab-predict-q">{predict.question}</div>
              <p style={{ fontSize: 11, color: "#83829a", marginBottom: 10 }}>预测依据当前实验参数；{learningMode === "free" ? "可跳过预测，直接播放。" : "调整条件后需重新提交。"}</p>
              <div className="mmlab-predict-opts">
                {predict.options.map((o, i) => (
                  <button key={i} disabled={submitted}
                    className={`mmlab-popt${chosen === i ? " chosen" : ""}${revealed && o.correct ? " right" : ""}${revealed && chosen === i && !o.correct ? " wrong" : ""}`}
                    onClick={() => setChosen(i)}>{String.fromCharCode(65 + i)}. {o.label}</button>
                ))}
              </div>
              {!submitted ? (
                <button className="mmlab-btn primary" style={{ marginTop: 10 }} disabled={chosen === null} onClick={() => {
                  const wrong = !predict?.options[chosen!]?.correct;
                  pause(); reset(); setSubmitted(true); setObserved(false); setRevealed(false); setNotice(wrong ? "已提交错误预测：左侧播放物理模型的正确运动，右侧展示该预测对应的运动示意。可观察后揭晓解析。" : "预测已记录。请释放观察，再揭晓解析。");
                  if (wrong && model.canPlay(evidence, values)) setRunning(true);
                  else if (wrong) setObserved(true);
                  onRecord?.({ name: model.title, mechanics: { model: modelId as ExperimentConditions["model"], parameters: { ...values }, prediction: chosen ?? undefined }, detail: `已提交预测 · ${predict?.options[chosen!]?.label}` });
                }}>提交预测</button>
              ) : (
                <div className="mmlab-predict-fb">
                  {!revealed ? <div><p>预测已记录，先用实验检验你的判断。</p><button className="mmlab-btn" disabled={!observed} onClick={() => { pause(); revealPrediction(); }}>揭晓与解析</button>{!observed && <p>释放后暂停或完成一次实验，即可揭晓。</p>}</div> : predict.options[chosen!]?.correct
                    ? <div className="ok">✓ 预测与当前模型一致，可继续改变条件验证。</div>
                    : <div className="bad">✗ 这是常见误区：<b>{predict.options[chosen!]?.misconception}</b>
                      {inclineMisconception && chosen !== null && <>
                        <PredictionAnalysis model={modelId} parameters={values} prediction={chosen} />
                      </>}
                    </div>}
                  <button className="mmlab-link" onClick={() => { reset(); setObserved(false); setRevealed(false); setSubmitted(false); setChosen(null); }}>重新预测</button>
                </div>
              )}
            </div>
            </details>
          )}

          <h3 className="mmlab-section-title">实验条件</h3>
          <button className="mmlab-link" onClick={() => applyConditions(model.defaults)}>恢复默认参数</button>
          <div className="mmlab-presets" aria-label="常用实验条件">
            {(modelId === "incline" ? [{ label: "光滑斜面", values: { mu: 0, muStatic: 0 } }, { label: "小倾角静止", values: { theta: 5, mu: 0.2, muStatic: 0.25 } }, { label: "45°斜面", values: { theta: 45 } }]
              : modelId === "pulley" ? [{ label: "无摩擦", values: { mu: 0 } }, { label: "静止对照", values: { mA: 5, mB: 0.5, mu: 0.3 } }]
              : modelId === "collision" ? [{ label: "等质量弹性", values: { m1: 2, m2: 2, e: 1 } }, { label: "碰后粘连", values: { e: 0 } }]
              : [{ label: "较软弹簧", values: { k: 20 } }, { label: "较硬弹簧", values: { k: 100 } }]).map(preset => <button key={preset.label} onClick={() => applyConditions({ ...values, ...preset.values } as Values)}>{preset.label}</button>)}
          </div>
          {model.params.map((p) =>
            p.kind === "slider" ? (
              <div className="mmlab-field" key={p.key}>
                <div className="lab"><span>{p.label}</span><label className="mmlab-number-wrap"><ParameterNumber key={`${modelId}:${p.key}:${values[p.key]}`} label={p.label} value={values[p.key]} min={p.min} max={p.max} step={p.step} decimals={p.dec} onCommit={value => updateParameter(p.key, value)}/><span>{p.unit ?? ""}</span></label></div>
                <input aria-label={p.label} type="range" min={p.min} max={p.max} step={p.step} value={values[p.key]}
                  onChange={(e) => updateParameter(p.key, +e.target.value)} />
              </div>
            ) : (
              <div className="mmlab-field" key={p.key}>
                <div className="lab"><span>{p.label}</span></div>
                <div className="mmlab-seg">
                  {p.options.map((o) => (
                    <button key={o.value} className={values[p.key] === o.value ? "on" : ""}
                      onClick={() => updateParameter(p.key, o.value)}>{o.label}</button>
                  ))}
                </div>
              </div>
            )
          )}
          <div className="mmlab-parameter-play">
            <p role="status">{running ? "运行中，可随时暂停" : state.done && canPlay ? "本次演示已结束，可重播" : elapsed > 0 ? "已暂停，继续时保持当前进度" : observed && !canPlay ? "已释放，物体保持静止" : needPredict ? "已重置，等待提交预测后释放" : "已重置，等待释放"}</p>
            <button className="mmlab-btn primary" disabled={needPredict} onClick={play}>{playLabel}{!running && elapsed === 0 && !state.done ? " · 按当前条件播放" : ""}</button>
            {observed && <button className="mmlab-link" aria-expanded={!!observation} aria-controls={observation ? observationId : undefined} onClick={showObservation}>查看本次观察解释</button>}
            {observation && <ObservationExplanation key={observation.revision} id={observationId} observation={observation.data} onClose={() => setObservation(null)} onDerivation={openFullDerivation}/>}
          </div>

          <h3 className="mmlab-section-title">实时观察与对照</h3>
          <details className="mmlab-reference" open={revealed}><summary>理论参考（观察后核对）</summary>
          <div className="mmlab-stats">
            {model.stats(evidence, state).map((st) => (
              <div className="mmlab-stat" key={st.k}><div className="k">{st.k}</div>
                <div className="v">{st.v}<small>{st.u}</small></div></div>
            ))}
          </div>
          </details>

          {usesPhysics && <details className="mmlab-question" aria-live="off"><summary>运动数据与模型说明</summary>
            <span>Matter.js · 固定步长 1/120 s · 无空气阻力</span>
            <p>仿真时间 {(snapshot?.time ?? 0).toFixed(3)} s{snapshot?.done ? " · 到达测量边界，实验结束（并非撞停）" : ""}</p>
            {modelId === "incline" ? <>
              <p>理论加速度 {evidence.answer.a.toFixed(3)} m/s²；仿真速度 {state.v.toFixed(3)} m/s</p>
              <p>仿真位移 {(snapshot?.distance ?? 0).toFixed(3)} m；理论速度 {(evidence.answer.a * (snapshot?.time ?? 0)).toFixed(3)} m/s</p>
              <p>上方 a、N、f 为理论值。滑块限制转动；μs 不小于 μ，调整时会联动。</p>
            </> : <>
              <p>仿真 v₁ {state.v1.toFixed(3)} / v₂ {state.v2.toFixed(3)} m/s</p>
              <p>仿真动量 {(snapshot?.momentum ?? values.m1 * values.v0).toFixed(3)} kg·m/s</p>
              <p>仿真动能 {(snapshot?.energy ?? values.m1 * values.v0 ** 2 / 2).toFixed(3)} J；上方为理论结果。</p>
            </>}
          </details>}
          <div className={`mmlab-pill${canPlay ? "" : " locked"}`}>
            <span className="dot" />
            {state.done && canPlay ? "实验结束 · 可重播" : canPlay ? (running ? "运行中" : elapsed > 0 ? "已暂停 · 可继续" : "待释放") : observed ? "已释放 · 保持静止 · a = 0" : "静止条件 · 待释放验证"}
          </div>

          <div className={`mmlab-switch${showForces ? " on" : ""}`} role="switch" aria-checked={showForces} tabIndex={0} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setShowForces(v => !v); } }} onClick={() => setShowForces((v) => !v)}>
            <span className="track" /><span>显示受力/速度箭头</span>
          </div>
          <div className={`mmlab-switch${showDerivation ? " on" : ""}`} role="switch" aria-checked={showDerivation} tabIndex={0} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setShowDerivation(v => !v); } }} onClick={() => setShowDerivation((v) => !v)}>
            <span className="track" /><span>查看因果推导</span>
          </div>



          <div ref={derivationTarget} tabIndex={-1} aria-label="完整因果推导" className="mmlab-derivation-target" hidden={!showDerivation}>
            <CausalAnalysis model={modelId} parameters={values} standard={evidence.causalChain} prediction={revealed && !inclineMisconception ? chosen ?? undefined : undefined} />
          </div>
        </div>
      </div>
      )}
      {!isSandbox && comparisonTrials.length === 2 && <div ref={comparisonSection} className="mmlab-comparison-anchor"><ComparisonPlayer key={JSON.stringify(comparisonTrials.map(trial => [trial.slot, trial.parameters]))} trials={comparisonTrials} active={active} onBeforePlay={pause} controlRef={comparisonRef}/></div>}
      {guidedMisconception && <InclineGuidedComparison key={guidedMisconception} misconception={guidedMisconception} active={active} onBeforePlay={pause}
        onObserved={() => onLearningEvent?.({ type: "comparison.observed", knowledgeId: "incline.prediction", outcome: "unscored", practiceTarget: guidedMisconception })}
        onPractice={onTargetedPractice && (() => onTargetedPractice(guidedMisconception))} />}
    </div>
  );
}
