import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

// Transpile the actual browser engine module with the project's installed compiler.
const engineUrl = new URL("../modules/mechanics/simulation/engine.ts", import.meta.url);
const source = ts.transpileModule(fs.readFileSync(engineUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const loaded = { exports: {} };
new Function("require", "module", "exports", source)(createRequire(engineUrl), loaded, loaded.exports);
const { createSimulation, FIXED_STEP } = loaded.exports;
const presentationUrl = new URL("../modules/mechanics/simulation/presentation.ts", import.meta.url);
const presentation = { exports: {} };
new Function("require", "module", "exports", ts.transpileModule(fs.readFileSync(presentationUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(createRequire(presentationUrl), presentation, presentation.exports);
const { interpolateSnapshot, fitVectorScale, inclineDiagram } = presentation.exports;
const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance,
  `${label}: actual=${actual}, expected=${expected}, tolerance=${tolerance}`);

test("incline trail samples fixed physical times and freezes with the completed run", () => {
  const parameters = { theta: 30, mu: 0.2, muStatic: 0.25, mass: 2 };
  const sim = createSimulation("incline", parameters);
  try {
    for (let i = 0; i < 120; i++) sim.step();
    const trail = sim.readTrail();
    assert.equal(trail.length, 6);
    let previousGap = 0;
    for (let i = 0; i < trail.length; i++) {
      near(trail[i].time, i * 0.2, 1e-12, "fixed interval");
      if (i) {
        const gap = Math.hypot(trail[i].x - trail[i-1].x, trail[i].y - trail[i-1].y);
        assert.ok(gap > previousGap, "Equal-time gaps grow with speed"); previousGap = gap;
      }
    }
    // Reading/publishing at a different frequency cannot introduce extra points.
    assert.strictEqual(sim.readTrail(), trail);
    while (!sim.read().done) sim.step();
    const endTrail = sim.readTrail();
    for (let i = 0; i < 100; i++) sim.step();
    assert.strictEqual(sim.readTrail(), endTrail);
    assert.ok(endTrail.at(-1).time <= sim.read().time);
  } finally { sim.dispose(); }
  const replay = createSimulation("incline", parameters);
  assert.equal(replay.readTrail().length, 1); replay.dispose();
  const stationary = createSimulation("incline", { ...parameters, theta: 5 });
  for (let i = 0; i < 100; i++) stationary.step();
  assert.deepEqual(stationary.readTrail(), []); stationary.dispose();
});

for (const e of [0, 1]) {
  for (const [m1, m2, v0] of [[2, 1, 3], [0.5, 5, 5], [5, 0.5, 1]]) {
    test(`collision e=${e} m1=${m1} m2=${m2} v0=${v0}`, () => {
      const sim = createSimulation("collision", { m1, m2, v0, e });
      try {
        let st = sim.read();
        while (!st.collided && !st.done) st = sim.step();
        assert.equal(st.collided, 1);
        for (let i = 0; i < 12; i++) st = sim.step();
        near(st.v1, (m1 - e * m2) / (m1 + m2) * v0, 0.025, "v1");
        near(st.v2, m1 * (1 + e) / (m1 + m2) * v0, 0.025, "v2");
        near(st.momentum, m1 * v0, 0.02, "momentum");
        if (e === 1) near(st.energy, m1 * v0 ** 2 / 2, 0.05, "energy");
        if (e === 0) {
          const separation = st.x2 - st.x1;
          for (let i = 0; i < 20; i++) st = sim.step();
          near(st.x2 - st.x1, separation, 0.05, "sticking separation");
        }
      } finally { sim.dispose(); }
    });
  }
}

for (const [theta, mu, muStatic, mass] of [[30, 0, 0, 2], [30, 0.2, 0.25, 2], [60, 0.6, 0.8, 5], [5, 0, 0, 0.5]]) {
  test(`incline theta=${theta} friction=${mu} mass=${mass}`, () => {
    const sim = createSimulation("incline", { theta, mu, muStatic, mass });
    try {
      let st;
      for (let i = 0; i < 120; i++) st = sim.step();
      const angle = theta * Math.PI / 180;
      const a = 9.8 * (Math.sin(angle) - mu * Math.cos(angle));
      near(st.v, a * st.time, 0.02, "speed");
      near(st.distance, a * st.time ** 2 / 2, 0.04, "distance");
      const inward = { x: -Math.sin(angle), y: Math.cos(angle) };
      near((st.cx - 150) * inward.x + (st.cy - 120) * inward.y, -28, 0.1, "surface contact");
    } finally { sim.dispose(); }
  });
}

test("static friction holds without creep", () => {
  const sim = createSimulation("incline", { theta: 5, mu: 0.2, muStatic: 0.25, mass: 2 });
  for (let i = 0; i < 600; i++) sim.step();
  assert.equal(sim.read().distance, 0);
  assert.equal(sim.read().v, 0);
  sim.dispose();
});

test("fixed-step clock, repeatability, end and disposal freeze", () => {
  const params = { m1: 2, m2: 1, v0: 3, e: 1 };
  const a = createSimulation("collision", params), b = createSimulation("collision", params);
  near(a.step().time, FIXED_STEP, 1e-12, "single step"); b.step();
  for (let i = 0; i < 300; i++) { a.step(); b.step(); }
  assert.deepEqual(a.read(), b.read());
  assert.equal(a.read().done, 1);
  const end = a.read(); a.step(); assert.deepEqual(a.read(), end);
  b.dispose(); const stopped = b.read(); b.step(); assert.deepEqual(b.read(), stopped);
  a.dispose();
});

test("render interpolation smooths geometry without inventing measurements or blending collision events", () => {
  const previous = { x1: 10, v1: 2, collided: 0, done: 0 };
  const current = { x1: 20, v1: 4, collided: 0, done: 0 };
  assert.equal(interpolateSnapshot(previous, current, 0.25).x1, 12.5);
  assert.equal(interpolateSnapshot(previous, current, 0.25).v1, 4);
  assert.deepEqual(interpolateSnapshot(previous, { ...current, collided: 1 }, 0.25), { ...current, collided: 1 });
  assert.deepEqual(interpolateSnapshot(previous, { ...current, done: 1 }, 0.25), { ...current, done: 1 });
  assert.equal(previous.x1, 10);
});

test("incline arrows preserve one scale and stay inside margins throughout supported angles and masses", () => {
  for (let theta = 5; theta <= 60; theta += 5) for (const mass of [0.5, 2, 5]) {
    const angle = theta * Math.PI / 180, s = Math.sin(angle), c = Math.cos(angle);
    const G = mass * 9.8, N = G * c, f = 0.6 * N;
    const vectors = [80, 480].flatMap(along => {
      const x = 150 + c * along + s * 28, y = 120 + s * along - c * 28;
      return [{ x, y, dx: 0, dy: G }, { x, y, dx: s * N, dy: -c * N }, { x, y, dx: -c * f, dy: -s * f }];
    });
    const scale = fitVectorScale(vectors, 3.4);
    assert.ok(scale > 0);
    for (const v of vectors) {
      assert.ok(v.x + v.dx * scale >= 40 - 1e-8 && v.x + v.dx * scale <= 780 + 1e-8);
      assert.ok(v.y + v.dy * scale >= 40 - 1e-8 && v.y + v.dy * scale <= 620 + 1e-8);
    }
  }
});

test("toe angle arc equals the actual incline angle and camera includes every force endpoint", () => {
  for (const theta of [5, 15, 30, 45, 60]) for (const mass of [0.5, 2, 5]) {
    const radians = theta * Math.PI / 180, G = mass * 9.8, N = G * Math.cos(radians);
    for (const mu of [0, 0.01, 0.6]) {
      const f = mu * N, d = inclineDiagram(theta, G, N, f);
      const a = { x: d.arcStart.x-d.toe.x, y: d.arcStart.y-d.toe.y };
      const b = { x: d.arcEnd.x-d.toe.x, y: d.arcEnd.y-d.toe.y };
      near(Math.acos((a.x*b.x+a.y*b.y)/(Math.hypot(a.x,a.y)*Math.hypot(b.x,b.y)))*180/Math.PI, theta, 1e-8, "toe angle");
      near(Math.atan2(d.toe.y-d.start.y,d.toe.x-d.start.x)*180/Math.PI,theta,1e-10,"surface angle");
      const [left,top,width,height] = d.viewBox.split(" ").map(Number);
      for (const along of [80, 490]) {
        const x=150+d.c*along+d.s*28,y=120+d.s*along-d.c*28;
        for (const [dx,dy] of [[0,G],[d.s*N,-d.c*N],[-d.c*f,-d.s*f]]) {
          assert.ok(x+dx*d.scale>=left&&x+dx*d.scale<=left+width);
          assert.ok(y+dy*d.scale>=top&&y+dy*d.scale<=top+height);
        }
      }
    }
  }
});
