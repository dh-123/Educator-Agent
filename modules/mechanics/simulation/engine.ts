import Matter from "matter-js";

// SI quantities are converted at the engine boundary. Matter uses pixels and milliseconds.
export const FIXED_STEP = 1 / 120;
export const PIXELS_PER_METRE = 60;
export const GRAVITY = 9.8;
export const TRAIL_INTERVAL = 0.2;
export type TrailPoint = { time: number; x: number; y: number; along: number };
const BASE_SECONDS = 1 / 60;
const { Engine, Bodies, Body, Composite, Events, Constraint } = Matter;

export type SimulationKind = "incline" | "collision";
export type Snapshot = Record<string, number>;
export interface Simulation {
  read: () => Snapshot;
  readTrail: () => readonly TrailPoint[];
  step: () => Snapshot;
  dispose: () => void;
}

export function createSimulation(kind: SimulationKind, values: Record<string, number>, optionsOverride: { inclineEnd?: number } = {}): Simulation {
  // Collision world is larger than its viewport to keep the supported 1 m/s minimum
  // above Matter's resting-contact threshold, without changing global solver internals.
  const worldScale = kind === "collision" ? 4 : 1;
  const pixelsPerMetre = PIXELS_PER_METRE * worldScale;
  const engine = Engine.create({ enableSleeping: false, positionIterations: 12, velocityIterations: 12, constraintIterations: 4 });
  engine.gravity.y = kind === "incline" ? 1 : 0;
  engine.gravity.scale = GRAVITY * PIXELS_PER_METRE / 1e6;
  let time = 0;
  let done = false;
  let collided = false;
  let collisionTime = -1;
  let disposed = false;
  const options = { friction: 0, frictionStatic: 0, frictionAir: 0, restitution: 0, slop: 0.0001 };
  const bodies: Matter.Body[] = [];
  let tangent = { x: 1, y: 0 };
  let origin = { x: 0, y: 0 };
  let sliding = false;
  let normal = 0;
  let friction = 0;
  let trail: readonly TrailPoint[] = [];

  if (kind === "incline") {
    const angle = values.theta * Math.PI / 180;
    tangent = { x: Math.cos(angle), y: Math.sin(angle) };
    const inward = { x: -tangent.y, y: tangent.x };
    normal = values.mass * GRAVITY * Math.cos(angle);
    sliding = Math.tan(angle) > values.muStatic;
    friction = sliding ? values.mu * normal : values.mass * GRAVITY * Math.sin(angle);
    const ramp = Bodies.rectangle(150 + tangent.x * 260 + inward.x * 20, 120 + tangent.y * 260 + inward.y * 20, 520, 40,
      { ...options, isStatic: true, angle });
    origin = { x: 150 + tangent.x * 80 - inward.x * 28, y: 120 + tangent.y * 80 - inward.y * 28 };
    const block = Bodies.rectangle(origin.x, origin.y, 56, 56, { ...options, angle, isStatic: !sliding });
    if (sliding) { Body.setMass(block, values.mass); Body.setInertia(block, Infinity); }
    bodies.push(block);
    if (sliding) trail = [{ time: 0, x: origin.x, y: origin.y, along: 80 }];
    Composite.add(engine.world, [ramp, block]);
  } else {
    const first = Bodies.rectangle(180 * worldScale, 318 * worldScale, 78 * worldScale, 44 * worldScale, { ...options, restitution: values.e });
    const second = Bodies.rectangle(520 * worldScale, 318 * worldScale, 78 * worldScale, 44 * worldScale, { ...options, restitution: values.e });
    Body.setMass(first, values.m1); Body.setMass(second, values.m2);
    Body.setInertia(first, Infinity); Body.setInertia(second, Infinity);
    Body.setVelocity(first, { x: values.v0 * pixelsPerMetre * BASE_SECONDS, y: 0 });
    bodies.push(first, second);
    Composite.add(engine.world, bodies);
    Events.on(engine, "collisionStart", () => { if (!collided) collisionTime = time + FIXED_STEP; collided = true; });
    let joined = false;
    Events.on(engine, "afterUpdate", () => {
      if (collided && values.e === 0 && !joined) {
        // A permanent joint models sticking, rather than merely zero restitution.
        joined = true;
        Composite.add(engine.world, Constraint.create({ bodyA: first, bodyB: second,
          length: second.position.x - first.position.x, stiffness: 1, damping: 0 }));
      }
    });
  }

  const velocity = (body: Matter.Body) => {
    const v = Body.getVelocity(body);
    return { x: v.x / (pixelsPerMetre * BASE_SECONDS), y: v.y / (pixelsPerMetre * BASE_SECONDS) };
  };
  const read = (): Snapshot => {
    if (kind === "incline") {
      const block = bodies[0];
      const v = velocity(block);
      const distance = ((block.position.x - origin.x) * tangent.x + (block.position.y - origin.y) * tangent.y) / PIXELS_PER_METRE;
      return { time, along: 80 + distance * PIXELS_PER_METRE, cx: block.position.x, cy: block.position.y,
        v: v.x * tangent.x + v.y * tangent.y, distance, N: normal, f: friction,
        a: sliding ? GRAVITY * (Math.sin(values.theta * Math.PI / 180) - values.mu * Math.cos(values.theta * Math.PI / 180)) : 0,
        done: done ? 1 : 0 };
    }
    const v1 = velocity(bodies[0]).x, v2 = velocity(bodies[1]).x;
    return { time, x1: bodies[0].position.x / worldScale, x2: bodies[1].position.x / worldScale, v1, v2,
      momentum: values.m1 * v1 + values.m2 * v2, energy: (values.m1 * v1 ** 2 + values.m2 * v2 ** 2) / 2,
      collided: collided ? 1 : 0, collisionTime, done: done ? 1 : 0 };
  };
  return {
    read,
    readTrail: () => trail,
    step: () => {
      if (done || disposed) return read();
      if (kind === "incline" && !sliding) { done = true; return read(); }
      if (kind === "incline") {
        // Explicit Coulomb friction keeps the textbook μ independent of Matter's contact tuning.
        const force = friction * PIXELS_PER_METRE / 1e6;
        Body.applyForce(bodies[0], bodies[0].position, { x: -tangent.x * force, y: -tangent.y * force });
      }
      Engine.update(engine, FIXED_STEP * 1000);
      time += FIXED_STEP;
      const snapshot = read();
      // Sample physical positions, independently of RAF frequency and playback speed.
      // 0.2 s is exactly 24 fixed steps; no extrapolated dots after the run ends.
      if (kind === "incline" && time + 1e-9 >= trail.length * TRAIL_INTERVAL) {
        trail = [...trail, { time: trail.length * TRAIL_INTERVAL, x: snapshot.cx, y: snapshot.cy, along: snapshot.along }];
      }
      // Freeze at the measurement boundary. This is an experiment end, not an impact or zero velocity.
      done = kind === "incline" ? snapshot.along >= (optionsOverride.inclineEnd ?? 480) : snapshot.x1 >= 740 || snapshot.x2 >= 740 || snapshot.x1 <= 65 || time >= 8;
      return read();
    },
    dispose: () => { disposed = true; Events.off(engine, "collisionStart"); Events.off(engine, "afterUpdate"); Composite.clear(engine.world, false); Engine.clear(engine); },
  };
}
