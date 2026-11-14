"use client";

import type { ExperimentSceneProps } from "../../contracts";

export default function ChemistryScene({ running = true, connected: annotate = true, value: progress = 65, compact = false }: ExperimentSceneProps) {
  return <svg viewBox="0 0 820 410" className={`st-scene-svg ${compact ? "is-compact" : ""}`} role="img" aria-label="滴加氢氧化钠溶液后，硫酸铜溶液中形成蓝色沉淀的现象示意图">
    <defs><linearGradient id="solutionFill" x2="0" y2="1"><stop stopColor="#dfedf8" stopOpacity=".6"/><stop offset="1" stopColor="#c2dced" stopOpacity=".8"/></linearGradient></defs>
    <ellipse cx="420" cy="352" rx="170" ry="12" fill="#e8edf2"/>
    <path d="M294 150V316Q294 339 318 339H522Q546 339 546 316V150" fill="url(#solutionFill)" stroke="#92a9bc" strokeWidth="2.4"/>
    <path d="M294 150Q420 164 546 150" fill="none" stroke="#b5cdda" strokeWidth="2"/>
    <path d="M285 91H546L558 108 546 113V150M294 150V113L285 105Z" fill="#f8fbfd" stroke="#9cabb7" strokeWidth="2"/>
    <path d="M311 126V310" stroke="white" strokeWidth="6" strokeLinecap="round" opacity=".7"/>
    <g fill="#6f97b7" fontSize="10" fontFamily="inherit">{[0,1,2].map(i=><g key={i}><path d={`M510 ${208+i*35}h17`} stroke="#9eb7c9"/><text x="484" y={212+i*35}>{150-i*50}</text></g>)}</g>
    <g fill="#719dbd" opacity={progress/110}>{Array.from({length:25},(_,i)=><ellipse key={i} cx={320+(i*37)%203} cy={305+(i*11)%24} rx={8+(i%3)*3} ry={4+(i%2)*2}/>)}</g>
    <g transform="translate(395 18) rotate(14)"><rect width="35" height="62" rx="8" fill="#e1e6ed" stroke="#a8b7c5"/><path d="M8 62h19v35l-9 21-10-21Z" fill="#f9fcff" stroke="#9eafc0" strokeWidth="1.5"/></g>
    <path d="M419 128Q401 149 419 153Q437 149 419 128Z" fill="#adcce1" className={running ? "st-droplet" : ""}/>
    {annotate && <g><ellipse cx="420" cy="183" rx="62" ry="23" fill="none" stroke="#99b1c7" strokeDasharray="5 5"/><path d="M482 183H615" stroke="#b4c3d0"/><text x="622" y="188" fill="#6e88a3" fontSize="12" fontFamily="inherit">接触与混合区域</text></g>}
    <g fontFamily="inherit" fill="#68829a"><text x="250" y="66" fontSize="13">NaOH 溶液</text><text x="130" y="254" fontSize="13">CuSO₄ 溶液</text><path d="M235 250H281" stroke="#a7bbc9"/><text x="420" y="388" textAnchor="middle" fontSize="13">CuSO₄ + 2NaOH → Cu(OH)₂↓ + Na₂SO₄</text></g>
    <rect x="588" y="80" width="103" height="28" rx="14" fill="#edf1f5"/><text x="639" y="98" textAnchor="middle" fill="#8b9bab" fontSize="10" fontFamily="inherit">实验现象示意</text>
  </svg>;
}
