"use client";

import type { ExperimentSceneProps } from "../../contracts";

export default function MechanicsScene({ running = true, connected: vectors = true, compact = false }: ExperimentSceneProps) {
  return <svg viewBox="0 0 820 410" className={`st-scene-svg ${compact ? "is-compact" : ""}`} role="img" aria-label="斜面上物块的受力与运动示意图">
    <defs><linearGradient id="planeFill" x2="0" y2="1"><stop stopColor="#edf0f1"/><stop offset="1" stopColor="#f5f6f7"/></linearGradient><marker id="forceArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10" fill="#c3845d"/></marker></defs>
    <path d="M160 330H690V107Z" fill="url(#planeFill)" stroke="#bcc6cd" strokeWidth="2"/>
    <path d="M160 330L690 107" stroke="#7c8e9f" strokeWidth="3"/>
    <path d="M240 330A80 80 0 0 0 234 299" fill="none" stroke="#c6a989" strokeWidth="2"/>
    <text x="250" y="315" fontSize="15" fill="#9b795d" fontFamily="inherit">θ</text>
    <g transform="translate(455 205) rotate(-23)"><rect x="-40" y="-58" width="80" height="58" rx="7" fill="#ead8c4" stroke="#b8946c" strokeWidth="2"/><path d="M-25-45H25" stroke="#fff8ef" strokeWidth="2"/><text y="-24" textAnchor="middle" fontSize="16" fill="#8b6d4e" fontFamily="inherit">m</text></g>
    {vectors && <g strokeWidth="2.5" fill="none" markerEnd="url(#forceArrow)"><path d="M448 180V295" stroke="#c3845d"/><path d="M448 180L405 77" stroke="#c3845d"/><path d="M448 180L333 229" stroke="#c3845d"/></g>}
    <g fontSize="14" fill="#ae8060" fontFamily="inherit"><text x="461" y="288">G</text><text x="382" y="76">N</text><text x="321" y="216">G∥</text></g>
    <path d="M550 150L610 125" stroke="#a7b7c2" strokeWidth="2" strokeDasharray="5 6" className={running ? "st-motion-flow" : ""}/>
    <text x="610" y="90" fontSize="12" fill="#9a8a78" fontFamily="inherit">忽略摩擦 · 受力示意</text>
    <path d="M160 350H690" stroke="#dfe4e8" strokeWidth="1"/><g stroke="#d6dfe5">{Array.from({length:18},(_,i)=><path key={i} d={`M${180+i*28} 334l-10 9`}/>)}</g>
  </svg>;
}

