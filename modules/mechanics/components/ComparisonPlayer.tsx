"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import AnimatedScene, { type SceneHandle } from "./AnimatedScene";
import { CollisionScene, InclineScene, PulleyScene, SpringScene } from "./scenes";
import { COMPARISON_DISTANCE, COMPARISON_INCLINE_END, createComparison, initialComparison, isStationary, type ComparisonTrial, type ComparisonFrame } from "../simulation/comparison";
import { FIXED_STEP } from "../simulation/engine";
import { fitVectorScale, inclineDiagram, interpolateSnapshot } from "../simulation/presentation";
import "./comparison.css";
import { comparisonSummary } from "../domain/comparison-summary";

export type ComparisonHandle = { pause: () => void };
const scenes = { incline: InclineScene, pulley: PulleyScene, collision: CollisionScene, spring: SpringScene };
const parameterNames: Record<string,string> = { theta:"倾角 θ",mass:"质量 m",mu:"动摩擦 μ",muStatic:"静摩擦 μs",mA:"质量 A",mB:"质量 B",m1:"质量 m₁",m2:"质量 m₂",v0:"初速度",e:"恢复系数",k:"劲度系数",amplitude:"振幅" };
const units: Record<string,string> = { theta:"°",mass:" kg",mA:" kg",mB:" kg",m1:" kg",m2:" kg",v0:" m/s",k:" N/m",amplitude:" m" };

export default function ComparisonPlayer({ trials, active, onBeforePlay, controlRef, onObserved }: {
  trials: ComparisonTrial[]; active: boolean; onBeforePlay: () => void; controlRef: Ref<ComparisonHandle>;
  onObserved?: () => void;
}) {
  // Parent keys this component by model + saved parameters. Equivalent saves must not
  // silently destroy a paused runner while leaving its last frame on screen.
  const [initial] = useState(() => initialComparison(trials));
  const [frame, setFrame] = useState(initial);
  const [playing, setPlaying] = useState(false), [started, setStarted] = useState(false), [speed, setSpeed] = useState(1);
  const runner = useRef<ReturnType<typeof createComparison> | null>(null);
  const renderers = useRef<(SceneHandle | null)[]>([]);
  const controls = useRef({ playing, speed, active });
  useEffect(() => { controls.current = { playing, speed, active }; }, [playing, speed, active]);
  const publish = (next: ComparisonFrame) => { setFrame(next); next.trials.forEach((trial, i) => renderers.current[i]?.publish(trial.state, trial.trail)); };
  function pause() { controls.current.playing = false; setPlaying(false); if (runner.current) publish(runner.current.read()); }
  useImperativeHandle(controlRef, () => ({ pause }));
  function reset() {
    controls.current.playing = false; setPlaying(false); setStarted(false);
    runner.current?.dispose(); runner.current = null; setFrame(initial);
    renderers.current.forEach(renderer => renderer?.publish(null));
  }
  function play() {
    if (playing) { pause(); return; }
    onBeforePlay();
    if (runner.current?.read().done) reset();
    if (initial.done) { setStarted(true); return; }
    runner.current ??= createComparison(trials);
    controls.current.playing = true; setPlaying(true); setStarted(true);
  }
  useEffect(() => {
    let raf = 0, last = performance.now(), accumulator = 0, lastPublish = 0;
    let currentRunner: ReturnType<typeof createComparison> | null = null;
    let previous = initial;
    const tick = (now: number) => {
      const delta = Math.min(0.1, (now - last) / 1000); last = now;
      if (controls.current.playing && controls.current.active && runner.current) {
        if (currentRunner !== runner.current) { currentRunner = runner.current; previous = currentRunner.read(); accumulator = 0; }
        accumulator += delta * controls.current.speed;
        let next = runner.current.read();
        let boundaryChanged = false;
        while (accumulator >= FIXED_STEP && !next.done) {
          previous = next; next = runner.current.step(); accumulator -= FIXED_STEP;
          boundaryChanged ||= next.trials.some((trial, i) => trial.arrivedAt !== previous.trials[i].arrivedAt);
        }
        next.trials.forEach((trial, i) => renderers.current[i]?.publish(interpolateSnapshot(previous.trials[i].state, trial.state, accumulator / FIXED_STEP), trial.trail));
        if (now - lastPublish >= 100 || boundaryChanged || next.done) { setFrame(next); lastPublish = now; }
        if (next.done) { controls.current.playing = false; setPlaying(false); accumulator = 0; }
      } else { accumulator = 0; previous = runner.current?.read() ?? initial; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); runner.current?.dispose(); runner.current = null; };
  }, [initial]);

  const kind = trials[0].evidence.scene.type;
  const drawing = useMemo(() => {
    if (kind === "incline") {
      const diagrams = trials.map(({ evidence }) => inclineDiagram(evidence.scene.params.thetaDeg, evidence.answer.Gw, evidence.answer.N, evidence.answer.f));
      const boxes = diagrams.map(diagram => diagram.viewBox.split(" ").map(Number));
      const left = Math.min(...boxes.map(b => b[0])), top = Math.min(...boxes.map(b => b[1]));
      return { diagramViewBox: `${left} ${top} ${Math.max(...boxes.map(b => b[0] + b[2])) - left} ${Math.max(...boxes.map(b => b[1] + b[3])) - top}`,
        forceScale: Math.min(...diagrams.map(diagram => diagram.scale)) };
    }
    if (kind === "spring") return { forceScale: 90 / Math.max(...trials.map(trial => trial.parameters.k * trial.parameters.amplitude)) };
    if (kind === "pulley") {
      const scales = trials.map(({ evidence }) => {
        const { T, f, N, GA, GB } = evidence.answer;
        return fitVectorScale([0, 138].flatMap(a => [
          { x: 200+a, y: 274, dx: T, dy: 0 }, { x: 200+a, y: 274, dx: -f, dy: 0 },
          { x: 200+a, y: 274, dx: 0, dy: -N }, { x: 200+a, y: 274, dx: 0, dy: GA },
          { x: 562, y: 340+a, dx: 0, dy: -T }, { x: 562, y: 340+a, dx: 0, dy: GB },
        ]), 105 / Math.max(T,f,N,GA,GB,1e-8), { left:70,top:145,right:730,bottom:540 });
      });
      return { forceScale: Math.min(...scales) };
    }
    return {};
  }, [kind, trials]);
  const allStatic = trials.every(isStationary);
  const differing = Object.keys(trials[0].parameters).filter(key => trials[0].parameters[key] !== trials[1].parameters[key]);
  const summary = comparisonSummary(trials, frame);
  return <section className="mmlab-comparison-player" aria-label="双动画同步对比">
    <div className="mmlab-comparison-heading"><div><h2>双动画同步对比</h2><p>同一物理时钟、同一显示尺度，各组独立计算；先到终点的一组等待另一组，静止组保持不动。</p></div><strong data-comparison-time={frame.time}>共同时间 {frame.time.toFixed(3)} s</strong></div>
    <div className="mmlab-comparison-controls">
      <button className="mmlab-btn primary" disabled={allStatic} onClick={play}>{allStatic ? "两组均为静止" : playing ? "暂停对比" : frame.done && started ? "同步重播" : started ? "继续对比" : "同步播放"}</button>
      <button className="mmlab-btn" onClick={reset}>重置对比</button>
      <label>播放速度 <select aria-label="对比播放速度" value={speed} onChange={event => setSpeed(Number(event.target.value))}><option value={1}>1×</option><option value={0.5}>0.5×</option><option value={0.25}>0.25×</option></select></label>
    </div>
    <div className="mmlab-comparison-differences"><strong>{differing.length === 0 ? "两组条件相同，可修改一个参数后重新保存 B" : `差异条件：${differing.map(key => parameterNames[key] ?? key).join("、")}`}</strong><p>{differing.length > 1 ? "当前改变了多个条件，无法把结果差异单独归因于其中一项。建议一次只改变一个条件；静、动摩擦联动时也请一并核对。" : "建议一次只改变一个条件，其余条件保持一致。"}</p></div>
    {summary && <div className="mmlab-comparison-summary" role="status"><strong>对比发现</strong><p>{summary}</p>{differing.length > 1 && <p>以上描述整体结果；本次存在多个变量差异。</p>}</div>}
    {onObserved && frame.time >= 0.25 && <button className="mmlab-btn" onClick={() => { pause(); onObserved(); }}>完成观察，检查理解</button>}
    {kind === "incline" && <p className="mmlab-comparison-explanation">两组从静止释放，沿面距离均为 {COMPARISON_DISTANCE.toFixed(3)} m，按滑块前缘到达坡脚计时。加速度 a = 合力 ÷ 质量；受力不同，不一定意味着加速度不同。</p>}
    {kind === "incline" && !allStatic && Math.abs(trials[0].evidence.answer.a - trials[1].evidence.answer.a) < 1e-8 && <p className="mmlab-comparison-explanation">当前两组加速度相同，因此应同时到达底端；不会为了视觉差异人为调整速度。</p>}
    <div className="mmlab-comparison-grid">{trials.map((trial, i) => {
      const lane = frame.trials[i], finished = lane.arrivedAt !== null;
      const status = lane.stationary ? "stationary" : finished ? "arrived" : playing ? "running" : started ? "paused" : "ready";
      const acceleration = trial.evidence.answer.a;
      return <article key={trial.slot} className="mmlab-comparison-lane" data-trial={trial.slot} data-trial-status={status} data-arrival-time={lane.arrivedAt ?? ""} data-trial-along={lane.state.along ?? ""}>
        <header><h3>实验 {trial.slot}</h3><span>{lane.stationary ? "静止 · 不会到达终点" : finished ? `已到达${kind === "incline" ? "底端" : "终点"} · 用时 ${lane.arrivedAt!.toFixed(3)} s` : playing ? "运行中" : started ? "已暂停" : "待同步播放"}</span></header>
        <p className="mmlab-comparison-conditions">{Object.entries(trial.parameters).map(([key,value], index) => <span key={key}>{index > 0 ? "，" : ""}<mark className={differing.includes(key) ? "is-different" : ""}>{parameterNames[key] ?? key}={value}{units[key] ?? ""}</mark></span>)}</p>
        {acceleration !== undefined && <p className="mmlab-comparison-values">加速度 <b>{acceleration.toFixed(3)} m/s²</b>{kind === "incline" && <> · 沿面合力 <b>{(trial.parameters.mass * acceleration).toFixed(3)} N</b> · 理论到达时间 {lane.stationary ? "不会到达" : `${Math.sqrt(2 * COMPARISON_DISTANCE / acceleration).toFixed(3)} s`}</>}</p>}
        <div className="mmlab-comparison-canvas"><AnimatedScene ref={handle => { renderers.current[i] = handle; }} Scene={scenes[kind]} evidence={trial.evidence} values={trial.parameters} state={lane.state} trail={lane.trail} showForces showReference playing={playing && active && !finished && !lane.stationary} elapsed={frame.time} observed={started || lane.stationary} inclineEnd={COMPARISON_INCLINE_END} {...drawing}/></div>
      </article>;
    })}</div>
  </section>;
}
