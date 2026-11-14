import type { Snapshot } from "./engine";

// Only interpolate geometry. Event flags and measured quantities retain the latest physical values.
export function interpolateSnapshot(previous: Snapshot, current: Snapshot, alpha: number): Snapshot {
  if (current.done || previous.collided !== current.collided) return current;
  const result = { ...current };
  const fraction = Math.max(0, Math.min(1, alpha));
  for (const key of ["cx", "cy", "along", "x1", "x2", "blockX"]) {
    if (Number.isFinite(previous[key]) && Number.isFinite(current[key])) result[key] = previous[key] + (current[key] - previous[key]) * fraction;
  }
  return result;
}

export type DiagramVector = { x: number; y: number; dx: number; dy: number };
// Use one scale for all vectors, preserving their relative magnitudes and label margins.
export function fitVectorScale(vectors: DiagramVector[], preferred: number, bounds = { left: 40, top: 40, right: 780, bottom: 620 }) {
  let scale = preferred;
  for (const { x, y, dx, dy } of vectors) {
    if (dx > 0) scale = Math.min(scale, (bounds.right - x) / dx);
    if (dx < 0) scale = Math.min(scale, (bounds.left - x) / dx);
    if (dy > 0) scale = Math.min(scale, (bounds.bottom - y) / dy);
    if (dy < 0) scale = Math.min(scale, (bounds.top - y) / dy);
  }
  return Math.max(0, scale);
}

// Screen coordinates: the plane slopes down to the right. Angle is measured at its toe
// from the leftward horizontal to the up-slope ray, not from the surface normal.
export function inclineDiagram(theta: number, gravity: number, normalForce: number, friction: number) {
  const radians = theta * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
  const start = { x: 150, y: 120 };
  const toe = { x: start.x + 520 * c, y: start.y + 520 * s };
  const centers = [80, 490].map(along => ({ x: start.x + c * along + s * 28, y: start.y + s * along - c * 28 }));
  const vectors = centers.flatMap(({ x, y }) => [
    { x, y, dx: 0, dy: gravity }, { x, y, dx: s * normalForce, dy: -c * normalForce },
    { x, y, dx: -c * friction, dy: -s * friction },
  ]);
  const scale = fitVectorScale(vectors, 110 / Math.max(gravity, normalForce, friction, 1e-8), { left: 65, top: 55, right: 760, bottom: 650 });
  const bottom = Math.max(toe.y + 65, ...vectors.map(v => v.y + v.dy * scale + 40));
  const radius = 58;
  return { start, toe, c, s, scale, viewBox: `60 0 720 ${Math.max(300, Math.ceil(bottom))}`,
    arcStart: { x: toe.x - radius, y: toe.y },
    arcEnd: { x: toe.x - radius * c, y: toe.y - radius * s },
    arc: `M${toe.x - radius} ${toe.y} A${radius} ${radius} 0 0 1 ${toe.x - radius * c} ${toe.y - radius * s}`,
  };
}
