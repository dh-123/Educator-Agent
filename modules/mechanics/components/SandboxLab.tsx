"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import Matter from "matter-js";
import { FIXED_STEP } from "../simulation/engine";

// Matter.js 沙盒 v3：Matter 只做物理，自绘 canvas（渐变+软阴影+拖尾+选中环）。
// 提升：Sleeping 稳定堆叠、提高迭代防穿透、重力方向控制、更跟手的拖拽、更丰富初始场景、精致背景。

const { Engine, Bodies, Composite, Mouse, MouseConstraint, Query, Events } = Matter;

type BodyMeta = { color: string; colorLight: string; stroke: string; kind: string };
type Ctrl = {
  add: (kind: "block" | "ball" | "plank") => void;
  addIncline: () => void;
  setGravity: (y: number) => void;
  reset: () => void;
  clear: () => void;
  deleteSelected: () => void;
  releaseDrag: () => void;
};

export type SandboxHandle = { pause: () => void };
export default function SandboxLab({ appearance = "standalone", active = true, controlRef }: {
  appearance?: "standalone" | "studio"; active?: boolean; controlRef?: Ref<SandboxHandle>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<Ctrl | null>(null);
  const [selectedInfo, setSelectedInfo] = useState<string | null>(null);
  const [gravity, setGravity] = useState(1);
  const [ready, setReady] = useState(false);
  const [objectCount, setObjectCount] = useState(0);
  const [playing, setPlaying] = useState(true);
  const playingRef = useRef(active);
  useEffect(() => { playingRef.current = active && playing; }, [active, playing]);
  useImperativeHandle(controlRef, () => ({ pause: () => { playingRef.current = false; ctrlRef.current?.releaseDrag(); setPlaying(false); } }), []);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Fixed world coordinates; CSS resize changes the camera, never the physical world.
    const W = 860;
    const H = 520;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = "100%";
    canvas.style.height = "auto";
    canvas.style.aspectRatio = `${W} / ${H}`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const engine = Engine.create();
    engine.enableSleeping = true; // 稳定堆叠、减少抖动
    engine.positionIterations = 8;
    engine.velocityIterations = 6;
    const world = engine.world;

    const meta = new Map<number, BodyMeta>();
    const M = (b: Matter.Body, m: BodyMeta) => { meta.set(b.id, m); return b; };

    const staticStyle: BodyMeta = { color: "#e4e8f3", colorLight: "#eef1f8", stroke: "#c3cbe0", kind: "台面" };
    const ground = M(Bodies.rectangle(W / 2, H - 18, W + 60, 36, { isStatic: true }), { ...staticStyle, kind: "地面" });
    const ceiling = M(Bodies.rectangle(W / 2, -18, W + 60, 36, { isStatic: true }), staticStyle);
    const wallL = M(Bodies.rectangle(-10, H / 2, 20, H * 2, { isStatic: true }), staticStyle);
    const wallR = M(Bodies.rectangle(W + 10, H / 2, 20, H * 2, { isStatic: true }), staticStyle);
    const ramp = M(Bodies.rectangle(W * 0.24, H * 0.62, 320, 22, { isStatic: true, angle: Math.PI / 7, friction: 0.6 }), { ...staticStyle, kind: "斜面" });
    ceiling.render.visible = false; wallL.render.visible = false; wallR.render.visible = false;
    Composite.add(world, [ground, ceiling, wallL, wallR, ramp]);
    const baseline = new Set([ground, ceiling, wallL, wallR, ramp].map(body => body.id));

    const mkBlock = (x: number, y: number, s = 46, color = "#a99cf0", light = "#d7d0fa") => M(Bodies.rectangle(x, y, s, s, { chamfer: { radius: 9 }, friction: 0.5, restitution: 0.1, density: 0.0018 }), { color, colorLight: light, stroke: "#8f83d6", kind: "方块" });
    const mkBall = (x: number, y: number, r = 24, color = "#6cc6ad", light = "#bceadd") => M(Bodies.circle(x, y, r, { friction: 0.35, restitution: 0.55, density: 0.0018 }), { color, colorLight: light, stroke: "#3f9c86", kind: "小球" });
    const mkPlank = (x: number, y: number) => M(Bodies.rectangle(x, y, 170, 18, { chamfer: { radius: 8 }, friction: 0.5, density: 0.0013 }), { color: "#c7bdf5", colorLight: "#e6e0fb", stroke: "#8f83d6", kind: "木板" });

    const seed = () => {
      Composite.add(world, [
        mkBlock(W * 0.58, 40), mkBlock(W * 0.58, 4), mkBlock(W * 0.66, 40, 46, "#b9a9f2", "#e0d8fb"),
        mkBall(W * 0.82, 30), mkPlank(W * 0.5, 120),
      ]);
    };
    seed();

    const mouse = Mouse.create(canvas);
    mouse.pixelRatio = dpr;
    const mc = MouseConstraint.create(engine, { mouse, constraint: { stiffness: 0.4, render: { visible: false } } });
    Composite.add(world, mc);
    const detach = () => {
      (mc as unknown as { body: Matter.Body | null }).body = null;
      mc.constraint.bodyB = null; mouse.button = -1;
    };

    let selected: Matter.Body | null = null;
    const setSelected = (b: Matter.Body | null) => {
      selected = b;
      if (b && !b.isStatic) {
        const m = meta.get(b.id);
        setSelectedInfo(`${m?.kind ?? "物体"} · 速度 ${(Math.hypot(b.velocity.x, b.velocity.y) * 60).toFixed(1)} px/s`);
      } else setSelectedInfo(null);
    };
    const onDown = () => {
      const hit = Query.point(Composite.allBodies(world).filter((b) => !b.isStatic), mouse.position);
      setSelected(hit[0] ?? null);
    };
    canvas.addEventListener("pointerdown", onDown);
    Events.on(mc, "startdrag", (e) => setSelected(e.source.body));
    const resize = new ResizeObserver(() => {
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextDpr !== dpr) {
        dpr = nextDpr; canvas.width = W * dpr; canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); mouse.pixelRatio = dpr;
      }
    });
    resize.observe(host);

    // ---------- 自绘 ----------
    const trails = new Map<number, { x: number; y: number }[]>();

    const drawBg = () => {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, appearance === "studio" ? "#fafbfd" : "#f4f1fb");
      g.addColorStop(1, appearance === "studio" ? "#f0f3f7" : "#eceff7");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      const rg = ctx.createRadialGradient(W * 0.5, H * 0.2, 0, W * 0.5, H * 0.2, W * 0.6);
      rg.addColorStop(0, "rgba(169,156,240,.18)");
      rg.addColorStop(1, "rgba(169,156,240,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(120,110,180,.10)";
      for (let x = 26; x < W; x += 28) for (let y = 26; y < H; y += 28) { ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill(); }
    };

    const drawBody = (b: Matter.Body) => {
      const m = meta.get(b.id);
      if (!m || b.render.visible === false) return;
      const { min, max } = b.bounds;
      ctx.save();
      if (!b.isStatic) { ctx.shadowColor = "rgba(90,80,160,.22)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 7; }
      ctx.beginPath();
      if (b.circleRadius) {
        ctx.arc(b.position.x, b.position.y, b.circleRadius, 0, Math.PI * 2);
      } else {
        const v = b.vertices;
        ctx.moveTo(v[0].x, v[0].y);
        for (let i = 1; i < v.length; i++) ctx.lineTo(v[i].x, v[i].y);
        ctx.closePath();
      }
      const g = ctx.createLinearGradient(min.x, min.y, min.x, max.y);
      g.addColorStop(0, m.colorLight);
      g.addColorStop(1, m.color);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.lineJoin = "round";
      ctx.lineWidth = 1.5; ctx.strokeStyle = m.stroke; ctx.stroke();
      if (selected === b) { ctx.setLineDash([7, 5]); ctx.lineWidth = 2.5; ctx.strokeStyle = "#6f5fe0"; ctx.stroke(); ctx.setLineDash([]); }
      ctx.restore();
    };

    const drawTrails = () => {
      for (const pts of trails.values()) {
        if (pts.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = "rgba(123,108,246,.25)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    };

    let raf = 0;
    let last = performance.now();
    let accumulator = 0;
    let lastReadout = 0;
    const loop = (now: number) => {
      const dt = Math.min(100, now - last); last = now;
      if (playingRef.current) accumulator += dt;
      else accumulator = 0;
      while (accumulator >= FIXED_STEP * 1000) {
      Engine.update(engine, FIXED_STEP * 1000);
      accumulator -= FIXED_STEP * 1000;
      // 拖尾更新
      for (const b of Composite.allBodies(world)) {
        if (b.isStatic || b.isSleeping) { trails.delete(b.id); continue; }
        const speed = Math.hypot(b.velocity.x, b.velocity.y);
        if (speed < 1.5) { trails.delete(b.id); continue; }
        let arr = trails.get(b.id);
        if (!arr) { arr = []; trails.set(b.id, arr); }
        arr.push({ x: b.position.x, y: b.position.y });
        if (arr.length > 12) arr.shift();
      }
      }
      if (now - lastReadout >= 100) {
        canvas.dataset.time = (engine.timing.timestamp / 1000).toFixed(3);
        if (selected) setSelected(selected);
        setObjectCount(Composite.allBodies(world).filter(body => !baseline.has(body.id)).length);
        lastReadout = now;
      }
      drawBg();
      drawTrails();
      Composite.allBodies(world).forEach(drawBody);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const removeDynamics = () => {
      detach();
      Composite.allBodies(world).filter((b) => !baseline.has(b.id)).forEach((b) => { meta.delete(b.id); trails.delete(b.id); Composite.remove(world, b); });
      setSelected(null);
    };

    ctrlRef.current = {
      releaseDrag: detach,
      add: (kind) => {
        const x = W * 0.5 + (Math.random() * 160 - 80);
        const b = kind === "block" ? mkBlock(x, 40) : kind === "ball" ? mkBall(x, 30) : mkPlank(x, 40);
        Composite.add(world, b);
      },
      addIncline: () => Composite.add(world, M(Bodies.rectangle(W * 0.5, 90, 240, 20, { isStatic: true, angle: Math.PI / 8, friction: 0.6 }), { ...staticStyle, kind: "斜面" })),
      setGravity: (y) => { engine.gravity.y = y; Composite.allBodies(world).forEach((b) => Matter.Sleeping.set(b, false)); },
      reset: () => { removeDynamics(); engine.gravity.y = 1; setGravity(1); accumulator = 0; seed(); },
      clear: () => removeDynamics(),
      deleteSelected: () => { if (selected && !selected.isStatic) { detach(); meta.delete(selected.id); trails.delete(selected.id); Composite.remove(world, selected); setSelected(null); } },
    };
    setReady(true);

    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      const mouseHandlers = mouse as unknown as Record<"mousemove" | "mousedown" | "mouseup" | "mousewheel", EventListener>;
      for (const name of ["mousemove", "mousedown", "mouseup", "wheel", "touchmove", "touchstart", "touchend"] as const) {
        const handler = ({ mousemove: mouseHandlers.mousemove, mousedown: mouseHandlers.mousedown, mouseup: mouseHandlers.mouseup,
          wheel: mouseHandlers.mousewheel, touchmove: mouseHandlers.mousemove, touchstart: mouseHandlers.mousedown, touchend: mouseHandlers.mouseup })[name];
        canvas.removeEventListener(name, handler);
      }
      Mouse.clearSourceEvents(mouse); Events.off(mc, "startdrag"); Events.off(engine, "beforeUpdate");
      ctrlRef.current = null;
      Composite.clear(world, false, true);
      Engine.clear(engine);
    };
  }, [appearance]);

  const seg = (label: string, val: number) => (
    <button className={`mmlab-sb-seg${gravity === val ? " on" : ""}`} disabled={!ready}
      onClick={() => { setGravity(val); ctrlRef.current?.setGravity(val); }}>{label}</button>
  );

  return (
    <div className="mmlab-sb">
      <style>{`
        .mmlab-sb{ display:flex; flex-direction:column; gap:12px; }
        .mmlab-sb-bar{ display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
        .mmlab-sb-btn{ padding:9px 14px; border-radius:12px; font-size:13px; font-weight:600; cursor:pointer;
          border:1px solid rgba(120,110,180,.16); background:rgba(255,255,255,.6); color:#2c2b3b; transition:transform .2s, background .2s, box-shadow .2s; }
        .mmlab-sb-btn:hover{ transform:translateY(-2px); background:rgba(255,255,255,.92); }
        .mmlab-sb-btn:disabled{ opacity:.5; cursor:not-allowed; transform:none; }
        .mmlab-sb-grav{ display:inline-flex; gap:2px; padding:3px; border-radius:11px; background:rgba(255,255,255,.6); border:1px solid rgba(120,110,180,.16); }
        .mmlab-sb-seg{ padding:6px 11px; border:none; background:transparent; border-radius:8px; font-size:12.5px; font-weight:600; color:#83829a; cursor:pointer; transition:.2s; }
        .mmlab-sb-seg.on{ background:#7b6cf6; color:#fff; }
        .mmlab-sb-seg:disabled{ opacity:.5; cursor:not-allowed; }
        .mmlab-sb-spacer{ flex:1; }
        .mmlab-sb-hint{ font-size:12.5px; color:#83829a; }
        .mmlab-sb-wrap{ position:relative; width:100%; }
        .mmlab-sb-canvas{ display:block; width:100%; max-width:960px; touch-action:none; border-radius:20px; overflow:hidden;
          border:1px solid rgba(120,110,180,.14); box-shadow:0 20px 50px rgba(120,110,180,.16); }
        .mmlab-sb-info{ position:absolute; left:14px; bottom:14px; font-size:12px; color:#5b4bd0;
          background:rgba(255,255,255,.82); border:1px solid rgba(123,108,246,.24); padding:7px 12px; border-radius:999px; backdrop-filter:blur(8px); }
      `}</style>

      <div className="mmlab-sb-bar">
        <button className="mmlab-sb-btn" disabled={!ready} onClick={() => { if (playing) ctrlRef.current?.releaseDrag(); setPlaying(value => !value); }}>{playing ? "暂停沙盒" : "继续沙盒"}</button>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.add("block")} disabled={!ready}>+ 方块</button>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.add("ball")} disabled={!ready}>+ 小球</button>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.add("plank")} disabled={!ready}>+ 木板</button>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.addIncline()} disabled={!ready}>+ 斜面</button>
        <span className="mmlab-sb-spacer" />
        <div className="mmlab-sb-grav">{seg("重力↓", 1)}{seg("失重", 0)}{seg("重力↑", -1)}</div>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.deleteSelected()} disabled={!ready || !selectedInfo}>删除选中</button>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.reset()} disabled={!ready}>↺ 重置</button>
        <button className="mmlab-sb-btn" onClick={() => ctrlRef.current?.clear()} disabled={!ready}>清空</button>
      </div>
      <div className="mmlab-sb-hint">拖动任意物体可抛掷；单击选中（虚线高亮）；切换重力看不同现象——开放探索，没有标准答案。</div>
      <div className="mmlab-sb-hint" role="status">自建物体：{objectCount} · {playing && active ? "沙盒运行中" : "沙盒已暂停"} · 重置恢复初始场景；清空保留基础台面与斜面。</div>
      <div className="mmlab-sb-wrap" ref={hostRef}>
        <canvas ref={canvasRef} className="mmlab-sb-canvas" />
        {selectedInfo && <div className="mmlab-sb-info">已选中：{selectedInfo}</div>}
      </div>
    </div>
  );
}
