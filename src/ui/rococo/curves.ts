export type Point = [x: number, y: number];
export type Curve = [from: Point, control: Point, control: Point, to: Point];

export const round = (value: number) => Math.round(value * 100) / 100;

/** A line whose curvature changes along its length. Scrolls and tendrils are all drawn with it. */
export function flow([x, y]: Point, degrees: number, length: number, curvatures: readonly number[], steps = 40): Point[] {
  let angle = (degrees * Math.PI) / 180;
  const points: Point[] = [[x, y]];
  for (let step = 0; step < steps; step += 1) {
    const at = (step / steps) * (curvatures.length - 1);
    const from = curvatures[Math.floor(at)]!;
    const to = curvatures[Math.floor(at) + 1] ?? from;
    angle += ((from + (to - from) * (at % 1)) * length) / steps;
    x += (Math.cos(angle) * length) / steps;
    y += (Math.sin(angle) * length) / steps;
    points.push([x, y]);
  }
  return points;
}

export function linePath(points: readonly Point[]): string {
  return `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`;
}

export function curvePath(curves: readonly Curve[]): string {
  const [start] = curves[0]!;
  const part = (points: Point[]) => points.map(([x, y]) => `${round(x)} ${round(y)}`).join(' ');
  return `M${part([start])}${curves.map(([, ...rest]) => `C${part(rest)}`).join('')}`;
}

/** The outline of a line that changes width. `widthAt` receives a position from 0 to 1. */
export function taper(points: readonly Point[], widthAt: (position: number) => number): string {
  const left: Point[] = [];
  const right: Point[] = [];
  points.forEach(([x, y], position) => {
    const before = points[Math.max(0, position - 1)]!;
    const after = points[Math.min(points.length - 1, position + 1)]!;
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    const half = widthAt(position / (points.length - 1)) / 2 / (Math.hypot(dx, dy) || 1);
    left.push([x - dy * half, y + dx * half]);
    right.unshift([x + dy * half, y - dx * half]);
  });
  return `${linePath([...left, ...right])}Z`;
}

export function sampleCurves(curves: readonly Curve[], steps = 14): Point[] {
  const at = (curve: Curve, t: number, axis: 0 | 1) => {
    const u = 1 - t;
    const [a, b, c, d] = curve.map((point) => point[axis]) as [number, number, number, number];
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
  };
  return curves.flatMap((curve, position) =>
    Array.from({ length: steps + 1 }, (_, step): Point => [at(curve, step / steps, 0), at(curve, step / steps, 1)])
      .slice(position === 0 ? 0 : 1),
  );
}

/** A leaf with its central vein, starting at a point and growing in the given direction. */
export function leafPath([x, y]: Point, angle: number, scale: number): string {
  const [cos, sin] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
  const at = (along: number, across: number) => `${round(x + along * cos - across * sin)} ${round(y + along * sin + across * cos)}`;
  return `M${at(0, 0)}C${at(4, -5)} ${at(11, -5)} ${at(17, 0)}C${at(11, 4)} ${at(4, 4)} ${at(0, 0)}ZM${at(1, 0)}L${at(14, 0)}`;
}

/** Very long vines have their leaves further apart, so that a large tree stays quick to draw. */
const MOST_LEAVES = 24;

/** Leaves at even distances along a line, on alternate sides. */
export function leavesAlong(points: readonly Point[], first: number, spacing: number, scale: number): string {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  }
  const gap = Math.max(spacing, total / MOST_LEAVES);
  const leaves: string[] = [];
  let walked = 0;
  let next = first;
  for (let i = 1; i < points.length; i += 1) {
    const [from, to] = [points[i - 1]!, points[i]!];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    for (; next <= walked + length && next < total - 14; next += gap) {
      const share = (next - walked) / length;
      const side = leaves.length % 2 === 0 ? 1 : -1;
      leaves.push(leafPath([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share], angle + side * 0.84, scale));
    }
    walked += length;
  }
  return leaves.join('');
}
