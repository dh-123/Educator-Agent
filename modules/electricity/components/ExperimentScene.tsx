"use client";

import type { ExperimentSceneProps } from "../../contracts";

export default function ElectricityScene({ running = true, connected = true, value = 6, compact = false, onToggle }: ExperimentSceneProps) {
  const lit = running;
  return (
    <svg viewBox="0 0 820 410" className={`st-scene-svg ${compact ? "is-compact" : ""}`} role="img" aria-label="电源连接两条并联支路的电路示意图，第二条支路含可切换开关">
      <defs>
        <radialGradient id="bulbGlow"><stop offset="0" stopColor="#f7c65b" stopOpacity=".34" /><stop offset="1" stopColor="#f7c65b" stopOpacity="0" /></radialGradient>
        <linearGradient id="batteryFill" x2="1" y2="1"><stop stopColor="#eff4f8"/><stop offset="1" stopColor="#dfe6ee"/></linearGradient>
      </defs>
      <g fill="none" stroke="#b9c6d4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M140 207 V95 H310 V268 M140 253 V352 H715 V170 M310 170 H488 M552 170 H715 M310 268 H363 M421 268 H488 M552 268 H715" />
        <path d="M715 170 V268" />
      </g>
      {running && <g fill="none" stroke="#527ba6" strokeWidth="3" strokeLinecap="round" className="st-current-flow"><path d="M140 207 V95 H310 V170 H488 M552 170 H715 V352 H140 V253"/>{connected && <path d="M310 170 V268 H488 M552 268 H715"/>}</g>}
      <g fill="#f9fbfd" stroke="#71869f" strokeWidth="2.5"><circle cx="310" cy="170" r="5"/><circle cx="310" cy="268" r="5"/><circle cx="715" cy="170" r="5"/><circle cx="715" cy="268" r="5"/></g>
      <rect x="112" y="204" width="56" height="52" rx="12" fill="url(#batteryFill)" stroke="#c6d1dc" />
      <path d="M118 224 H162 M126 238 H154" stroke="#44637f" strokeWidth="3.5" strokeLinecap="round" />
      <g fill="#6b7e94" fontSize="15" fontFamily="inherit"><text x="91" y="228">+</text><text x="92" y="245">−</text></g>
      <text x="140" y="286" fill="#63758b" textAnchor="middle" fontSize="13" fontFamily="inherit">{value.toFixed(1)} V</text>
      <Bulb x={520} y={170} active={lit} label="L₁" />
      <Bulb x={520} y={268} active={lit && connected} label="L₂" />
      <g role={onToggle ? "button" : undefined} tabIndex={onToggle ? 0 : undefined} aria-label="切换支路开关 S₂" aria-pressed={connected} onClick={onToggle} onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && onToggle) { e.preventDefault(); onToggle(); } }} className={onToggle ? "st-svg-switch" : ""}>
        <rect x="350" y="225" width="86" height="78" rx="12" fill="transparent" />
        <circle cx="367" cy="268" r="4.5" fill="white" stroke="#4d6e91" strokeWidth="2.4" />
        <circle cx="417" cy="268" r="4.5" fill="white" stroke="#4d6e91" strokeWidth="2.4" />
        <path d={connected ? "M370 265 L414 265" : "M370 265 L410 240"} fill="none" stroke="#4d6e91" strokeWidth="3.5" strokeLinecap="round" className="st-switch-line" />
        <text x="390" y="310" textAnchor="middle" fill="#61758c" fontSize="13" fontFamily="inherit">S₂</text>
      </g>
      <g fill="#68829e" fontSize="12" fontFamily="inherit"><text x="355" y="147">支路 1</text><text x="567" y="294">支路 2</text><text x="207" y="78">电流从这里出发</text></g>
      <g stroke="#8fa3b9" strokeWidth="1.3" fill="none"><path d="M251 82 l13 13 -13 13"/><path d="M664 335 l-13 17 13 17"/></g>
      <rect x="588" y="72" width="128" height="31" rx="15.5" fill="#eef2f5"/><text x="652" y="92" textAnchor="middle" fill="#7a8999" fontSize="11" fontFamily="inherit">理想电源 · 相同灯泡</text>
    </svg>
  );
}

function Bulb({ x, y, active, label }: { x: number; y: number; active: boolean; label: string }) {
  return <g>
    {active && <circle cx={x} cy={y} r="68" fill="url(#bulbGlow)" className="st-bulb-aura" />}
    <circle cx={x} cy={y} r="31" fill={active ? "#fff7df" : "#f3f5f7"} stroke={active ? "#d7a43e" : "#acb9c6"} strokeWidth="2.5"/>
    <path d={`M${x-13} ${y-13} L${x+13} ${y+13} M${x+13} ${y-13} L${x-13} ${y+13}`} stroke={active ? "#c89332" : "#acb9c6"} strokeWidth="2" strokeLinecap="round"/>
    <text x={x} y={y-52} fill="#536d88" textAnchor="middle" fontSize="15" fontFamily="inherit">{label}</text>
    {active && <g stroke="#e5c375" strokeWidth="1.5" strokeLinecap="round"><path d={`M${x-43} ${y-28} l-5 -3 M${x+43} ${y-28} l5 -3 M${x-43} ${y+28} l-5 3 M${x+43} ${y+28} l5 3`}/></g>}
  </g>;
}

