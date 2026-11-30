"use client";

import { useEffect, useId, useRef, type SVGProps } from "react";
import type { MechanicsEvidence } from "../domain/types";
import { fitVectorScale, inclineDiagram } from "../simulation/presentation";
import type { TrailPoint } from "../simulation/engine";

const C = { edge: "#9186bd", G: "#c94766", N: "#6052bd", T: "#3269af", f: "#16826b", v: "#6052bd", ink: "#3a335e" };
function fitForceLabels(svg: SVGSVGElement) {
  for (const label of svg.querySelectorAll<SVGTextElement>("[data-fit-label]")) {
    label.setAttribute("x", label.dataset.labelX!);
    const box = label.getBBox(), bounds = svg.viewBox.baseVal;
    const shift = Math.max(0, bounds.x + 12 - box.x) - Math.max(0, box.x + box.width - (bounds.x + bounds.width - 12));
    if (shift) label.setAttribute("x", String(Number(label.dataset.labelX) + shift));
  }
}
export interface SceneProps {
  evidence: MechanicsEvidence; values: Record<string, number>; state: Record<string, number>;
  showForces: boolean; showReference?: boolean;
  diagramViewBox?: string; forceScale?: number; inclineEnd?: number;
  trail?: readonly TrailPoint[];
}

function DiagramSVG({ viewBox, ...props }: SVGProps<SVGSVGElement>) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const update = () => {
      const matrix = svg.getScreenCTM();
      const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
      if (scale > 0) svg.style.setProperty("--diagram-label-size", `${Math.min(40, 12 / scale)}px`);
      // Keep longer force-value labels inside the shared camera without changing vectors.
      fitForceLabels(svg);
    };
    const observer = new ResizeObserver(update); observer.observe(svg); update();
    return () => observer.disconnect();
  }, [viewBox]);
  useEffect(() => { if (ref.current) fitForceLabels(ref.current); });
  return (<svg {...props} viewBox={viewBox} ref={ref}/>);
}

function Arrow({ x, y, dx, dy, label, color, labelDx = 10, labelDy = -9, anchor = "start", valueText, shortNote }: {
  x: number; y: number; dx: number; dy: number; label: string; color: string;
  labelDx?: number; labelDy?: number; anchor?: "start" | "end";
  valueText?: string; shortNote?: string;
}) {
  const id = useId().replace(/:/g, "");
  const length = Math.hypot(dx, dy);
  if (length < 1e-8) return null;
  // A head is never larger than a short vector; marker size is independent of shaft width.
  const size = Math.min(14, length * 0.45);
  const short = length < 16;
  const ux = dx / length, uy = dy / length;
  const depth = Math.min(7, length * 0.75), halfWidth = 3.5;
  const tipX = x + dx, tipY = y + dy;
  const head = `M${tipX - ux * depth - uy * halfWidth} ${tipY - uy * depth + ux * halfWidth} L${tipX} ${tipY} L${tipX - ux * depth + uy * halfWidth} ${tipY - uy * depth - ux * halfWidth}`;
  const labelDistance = Math.max(length, 44);
  const labelX = x + dx / length * labelDistance, labelY = y + dy / length * labelDistance;
  return <g data-arrow={label}>
    <defs><marker id={id} markerWidth={size} markerHeight={size} refX="8" refY="4" markerUnits="userSpaceOnUse" orient="auto" viewBox="0 0 8 8"><path d="M0 0L8 4L0 8L2 4Z" fill={color}/></marker></defs>
    {short && <line x1={x} y1={y} x2={tipX} y2={tipY} stroke="#fafbfd" strokeWidth="4.5" vectorEffect="non-scaling-stroke" strokeLinecap="round"/>}
    <line data-vector={label} x1={x} y1={y} x2={tipX} y2={tipY} stroke={color} strokeWidth="2.4" vectorEffect="non-scaling-stroke" markerEnd={short ? undefined : `url(#${id})`} strokeLinecap="round"/>
    {short && <g data-short-arrowhead={label} fill="none" strokeLinejoin="round" strokeLinecap="round"><path d={head} stroke="#fafbfd" strokeWidth="4" vectorEffect="non-scaling-stroke"/><path d={head} stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke"/></g>}
    {length < 44 && <line className="mmlab-vector-label" x1={x + dx} y1={y + dy} x2={labelX} y2={labelY} stroke={color} strokeWidth="0.8" strokeDasharray="2 3"/>}
    <text className="mmlab-vector-label" data-fit-label={valueText ? "true" : undefined} data-label-x={labelX + labelDx} x={labelX + labelDx} y={labelY + labelDy} fill={color} fontSize="15" fontWeight="600" textAnchor={anchor} paintOrder="stroke" stroke="#fafbfd" strokeWidth="4" strokeLinejoin="round">{valueText ?? label}</text>
    {short && shortNote && <text className="mmlab-vector-label" data-fit-label="true" data-label-x={labelX + labelDx} x={labelX + labelDx} y={labelY + labelDy - 30} fill={color} fontSize="13" textAnchor={anchor} paintOrder="stroke" stroke="#fafbfd" strokeWidth="4">{shortNote}</text>}
  </g>;
}

export function InclineScene({ evidence, state, showForces, diagramViewBox, forceScale, inclineEnd = 480, trail = [] }: SceneProps) {
  const { N, f, Gw } = evidence.answer;
  const theta = evidence.scene.params.thetaDeg;
  const diagram = inclineDiagram(theta, Gw, N, f);
  const { start, toe, c, s } = diagram;
  const scale = forceScale ?? diagram.scale;
  const cx = state.cx ?? start.x + c * state.along + s * 28;
  const cy = state.cy ?? start.y + s * state.along - c * 28;
  return <DiagramSVG viewBox={diagramViewBox ?? diagram.viewBox} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`斜面倾角 ${theta} 度，滑块受力与运动示意`} data-angle-deg={theta}>
    <defs><linearGradient id="incline-ramp" x2="0" y2="1"><stop stopColor="#e9ebf5"/><stop offset="1" stopColor="#d9dcee"/></linearGradient></defs>
    <line data-ground="incline" x1="80" y1={toe.y} x2="760" y2={toe.y} stroke="#b7bbc6" strokeWidth="1.5"/>
    <polygon points={`${start.x},${start.y} ${toe.x},${toe.y} ${start.x},${toe.y}`} fill="url(#incline-ramp)" stroke="#c7c6d6"/>
    <line x1={start.x} y1={start.y} x2={toe.x} y2={toe.y} stroke={C.edge} strokeWidth="2.5"/>
    <path data-angle-arc="incline" d={diagram.arc} fill="none" stroke={C.N} strokeWidth="1.8"/>
    <text className="mmlab-scene-label" x={toe.x - 100} y={toe.y + 30} fill={C.ink} fontSize="16">θ = {theta}°</text>
    {[80, inclineEnd].map((along, index) => {
      const x = start.x + c * along, y = start.y + s * along;
      return <g key={along} data-measurement={index ? "end" : "start"}>
        <line x1={x - s * 13} y1={y + c * 13} x2={x + s * 13} y2={y - c * 13} stroke="#737987" strokeDasharray="3 3"/>
      </g>;
    })}
    <g aria-label="每隔 0.2 秒的滑块中心轨迹" data-trail="incline" pointerEvents="none">
      {trail.filter(point => point.along <= state.along + 1e-6).map((point, index) => <circle key={point.time} data-trail-time={point.time} cx={point.x} cy={point.y} r="4.5" fill="#7b649d" fillOpacity={0.45 + 0.5 * (index + 1) / trail.length} stroke="#fafbfd" strokeWidth="0.7" vectorEffect="non-scaling-stroke"><title>{point.time.toFixed(1)} s</title></circle>)}
    </g>
    <g transform={`translate(${cx} ${cy}) rotate(${theta})`}><rect x="-28" y="-28" width="56" height="56" rx="8" fill="#c0b5ec" stroke="#9d91cb"/><text x="-12" y="-10" fill={C.ink} fontSize="15" fontWeight="600">m</text></g>
    {showForces && <g aria-label="理论受力图">
      <Arrow x={cx} y={cy} dx={0} dy={Gw * scale} label="G" color={C.G} labelDy={17}/>
      <Arrow x={cx} y={cy} dx={s * N * scale} dy={-c * N * scale} label="N" color={C.N}/>
      <Arrow x={cx} y={cy} dx={-c * f * scale} dy={-s * f * scale} label="f" color={C.f} labelDx={-10} labelDy={-18} anchor="end" valueText={`f = ${f.toFixed(2)} N`} shortNote="摩擦力较小"/>
      <circle cx={cx} cy={cy} r="2.8" fill={C.ink}/>
    </g>}
  </DiagramSVG>;
}

export function PulleyScene({ evidence, state, showForces, forceScale, diagramViewBox }: SceneProps) {
  const { T, f, N, GA, GB } = evidence.answer;
  const along = state.along, ax = 200 + along, ay = 274, bx = 562, by = 340 + along;
  const scale = forceScale ?? fitVectorScale([0, 138].flatMap(a => [
    { x: 200 + a, y: ay, dx: T, dy: 0 }, { x: 200 + a, y: ay, dx: -f, dy: 0 },
    { x: 200 + a, y: ay, dx: 0, dy: -N }, { x: 200 + a, y: ay, dx: 0, dy: GA },
    { x: bx, y: 340 + a, dx: 0, dy: -T }, { x: bx, y: 340 + a, dx: 0, dy: GB },
  ]), 105 / Math.max(T, f, N, GA, GB, 1e-8), { left: 70, top: 145, right: 730, bottom: 540 });
  return <DiagramSVG viewBox={diagramViewBox ?? "70 130 680 440"} preserveAspectRatio="xMidYMid meet" role="img" aria-label="滑轮连接体受力图，A 在桌面，B 悬挂">
    <line x1="90" y1="500" x2="730" y2="500" stroke="#b7bbc6" strokeWidth="1.5"/>
    <rect x="120" y="300" width="420" height="16" rx="5" fill="#daddeb"/>
    <path d="M156 316V500M506 316V500" stroke="#daddeb" strokeWidth="12"/>
    <circle cx="540" cy="296" r="22" fill="#d9dceb" stroke="#8b93b0" strokeWidth="2"/>
    <path d={`M${ax + 26} ${ay} H540 A22 22 0 0 1 562 296 V${by - 26}`} fill="none" stroke="#737c99" strokeWidth="2.5"/>
    <g transform={`translate(540 296) rotate(${along / 22 * 180 / Math.PI})`} stroke="#8b93b0" strokeWidth="2"><path d="M-16 0H16M0-16V16"/></g>
    <circle cx="540" cy="296" r="4" fill="#737c99"/>
    {[{ x: ax, y: ay, label: "A" }, { x: bx, y: by, label: "B" }].map(b => <g key={b.label} transform={`translate(${b.x} ${b.y})`}><rect x="-26" y="-26" width="52" height="52" rx="8" fill="#c0b5ec" stroke="#9d91cb"/><text x="-12" y="-10" fontSize="15" fill={C.ink}>{b.label}</text></g>)}
    <line data-measurement="end" x1="530" y1="474" x2="610" y2="474" stroke="#737987" strokeDasharray="4 4"/>
    <text className="mmlab-scene-label" x="620" y="459" fill="#515866" fontSize="13">测量终点</text>
    {showForces && <g aria-label="A、B 理论受力图">
      <Arrow x={ax} y={ay} dx={T * scale} dy={0} label="Tₐ" color={C.T}/>
      <Arrow x={ax} y={ay} dx={-f * scale} dy={0} label="f" color={C.f} labelDx={-10} anchor="end"/>
      <Arrow x={ax} y={ay} dx={0} dy={-N * scale} label="Nₐ" color={C.N} labelDx={-10} anchor="end"/>
      <Arrow x={ax} y={ay} dx={0} dy={GA * scale} label="Gₐ" color={C.G} labelDy={17}/>
      <Arrow x={bx} y={by} dx={0} dy={-T * scale} label="Tᵦ" color={C.T} labelDx={-10} anchor="end"/>
      <Arrow x={bx} y={by} dx={0} dy={GB * scale} label="Gᵦ" color={C.G} labelDy={17}/>
    </g>}
  </DiagramSVG>;
}

export function CollisionScene({ evidence, state, showForces, showReference = true, diagramViewBox }: SceneProps) {
  const { x1, x2, v1, v2 } = state;
  const velocityScale = 12; // Fixed throughout every run: approaching a boundary never shortens velocity arrows.
  const cart = (x: number, initial: number, label: string, fill: string) => <g transform={`translate(${x} 318)`}>
    <rect x="-39" y="-22" width="78" height="44" rx="8" fill={fill} stroke="#9d91cb"/>
    {[-26, 26].map(offset => <g key={offset} transform={`translate(${offset} 22) rotate(${(x - initial) / 10 * 180 / Math.PI})`}><circle r="10" fill="#818bad"/><path d="M-7 0H7M0-7V7" stroke="#f0edf8" strokeWidth="1.5"/></g>)}
    <text x="0" y="5" textAnchor="middle" fill={C.ink} fontSize="15" fontWeight="600">{label}</text>
  </g>;
  return <DiagramSVG viewBox={diagramViewBox ?? "0 175 900 280"} preserveAspectRatio="xMidYMid meet" role="img" aria-label="小车碰撞，速度箭头使用固定比例">
    <line data-track="collision" x1="20" y1="350" x2="880" y2="350" stroke="#b7bbc6" strokeWidth="1.5"/>
    {[65, 740].map(x => <g key={x}><line data-measurement="end" x1={x} y1="285" x2={x} y2="365" stroke="#949ba6" strokeDasharray="4 4"/><text className="mmlab-scene-label" x={x} y="390" fontSize="13" textAnchor="middle" fill="#515866">测量边界</text></g>)}
    {cart(x1, 180, "m₁", "#b8abe6")}{cart(x2, 520, "m₂", "#d0c6f0")}
    {showForces && <g aria-label="实时速度，非受力箭头">
      <Arrow x={x1} y={260} dx={v1 * velocityScale} dy={0} label={state.collided ? "v₁′" : "v₀"} color={C.v} labelDx={v1 < 0 ? -10 : 10} anchor={v1 < 0 ? "end" : "start"}/>
      <Arrow x={x2} y={260} dx={v2 * velocityScale} dy={0} label="v₂" color={C.v}/>
    </g>}
    {showReference && <text className="mmlab-scene-label" x="450" y="430" textAnchor="middle" fill="#515866" fontSize="14">理论动量 {evidence.answer.pBefore.toFixed(2)} kg·m/s · 理论动能损失 {evidence.answer.keLoss.toFixed(2)} J</text>}
  </DiagramSVG>;
}

export function SpringScene({ evidence, state, showForces, forceScale, diagramViewBox }: SceneProps) {
  const wall = 150, y = 280, equilibrium = 480, x = equilibrium + state.blockX;
  const end = x - 22, segment = (end - wall - 10) / 12;
  let path = `M${wall + 10} ${y}`;
  for (let i = 0; i < 12; i++) path += `L${wall + 10 + segment * (i + 0.5)} ${y + (i % 2 ? -20 : 20)} L${wall + 10 + segment * (i + 1)} ${y}`;
  const springForceScale = forceScale ?? 90 / (evidence.answer.k * evidence.answer.amplitude);
  return <DiagramSVG viewBox={diagramViewBox ?? "80 105 660 295"} preserveAspectRatio="xMidYMid meet" role="img" aria-label="弹簧振子，回复力指向平衡位置">
    <line data-track="spring" x1="110" y1="302" x2="710" y2="302" stroke="#b7bbc6" strokeWidth="1.5"/>
    <rect x={wall - 14} y="195" width="14" height="125" rx="4" fill="#cfd6e6"/>
    <line x1={equilibrium} y1="160" x2={equilibrium} y2="310" stroke="#8d82c5" strokeDasharray="5 5"/>
    <text className="mmlab-scene-label" data-equilibrium-label="spring" x={equilibrium} y="140" textAnchor="middle" fill={C.ink} fontSize="16">平衡位置 x = 0</text>
    <path d={path} fill="none" stroke="#8088ac" strokeWidth="3" strokeLinejoin="round"/>
    <g transform={`translate(${x} ${y})`}><rect x="-22" y="-22" width="44" height="44" rx="7" fill="#b8abe6" stroke="#9d91cb"/><text x="0" y="5" textAnchor="middle" fill={C.ink} fontSize="15">m</text></g>
    {showForces && <g>
      <Arrow x={x} y={205} dx={state.v * 12} dy={0} label="v" color={C.v} labelDx={state.v < 0 ? -10 : 10} anchor={state.v < 0 ? "end" : "start"}/>
      <Arrow x={x} y={350} dx={-evidence.answer.k * state.x * springForceScale} dy={0} label="F" color={C.f} labelDx={state.x > 0 ? -10 : 10} labelDy={18} anchor={state.x > 0 ? "end" : "start"}/>
    </g>}
  </DiagramSVG>;
}
