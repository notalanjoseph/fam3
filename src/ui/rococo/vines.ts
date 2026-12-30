import type { Line, LineStyle } from '../../layout/family-lines.ts';
import { curvePath, leafPath, leavesAlong, linePath, round, sampleCurves } from './curves.ts';
import type { Curve, Point } from './curves.ts';

/** Portraits are drawn over the lines, and this is how far their edge is from their centre. */
const PORTRAIT_EDGE = 38;
const TWIST = 32;
const TWIST_HEIGHT = 7;
/** Half the width of the opening between former partners. */
const PARTED = 11;
const BEND = 44;
/** How far a stem dips to pass behind people who stand between two partners. */
const DIP = 20;

/** Different kinds of link can start from one couple, so each kind has its own place in the gap. */
const START_SHIFT: Record<LineStyle, number> = {
  biological: 0, unknown: 0, partner: 0, former: 0, adoptive: -5, step: 5, guardian: 8,
};

export interface Vine {
  stem: string;
  leaves: string;
}

/** Turns the square corners of a parent line into a long, natural curve. */
export function drawVine({ style, points }: Line): Vine {
  const [start, corner, , end] = points as [Point, Point, Point, Point];
  const x = start[0] + START_SHIFT[style];
  const middle = corner[1];
  const [endX, endY] = [end[0], end[1] + 8];
  const turn = Math.max(start[1], middle - 24);
  const drop = turn - start[1];
  const sway = Math.min(6, drop / 12);
  const trunk: Curve = [
    [x, start[1]], [x - sway, start[1] + drop * 0.35], [x + sway, start[1] + drop * 0.7], [x, turn],
  ];
  const across = endX - x;
  const bend = Math.sign(across) * Math.min(BEND, Math.abs(across) / 2);
  const curves: Curve[] =
    Math.abs(across) < 12
      ? [trunk, [[x, turn], [x - 5, turn + (endY - turn) * 0.4], [endX + 5, turn + (endY - turn) * 0.7], [endX, endY]]]
      : [
          trunk,
          [[x, turn], [x, middle - 4], [x + bend * 0.4, middle - 2], [x + bend, middle - 2]],
          [[x + bend, middle - 2], [x + across * 0.4, middle - 2], [endX - across * 0.4, middle + 2], [endX - bend, middle + 2]],
          [[endX - bend, middle + 2], [endX - bend * 0.35, middle + 2], [endX, middle + 10], [endX, endY]],
        ];
  return {
    stem: curvePath(curves),
    leaves: style === 'biological' ? leavesAlong(sampleCurves(curves), 28, 24, 0.68) : '',
  };
}

export interface Twine extends Vine {
  /** Where the flower goes, and where the children's vines begin. */
  join: Point;
}

/** Two stems that twist around each other between partners, or stay apart for former partners. */
export function drawTwine({ style, points, joinX }: Line): Twine {
  const [from, to] = [...(points as [Point, Point])].sort((a, b) => a[0] - b[0]) as [Point, Point];
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy) || 1;
  const joinAt = joinX === undefined || dx === 0 ? length / 2 : ((joinX - from[0]) / dx) * length;
  const at = (along: number, across: number): Point => [
    from[0] + (dx * along - dy * across) / length,
    from[1] + (dy * along + dx * across) / length,
  ];
  const isFormer = style === 'former';
  const parts = [[Math.min(PORTRAIT_EDGE, length / 4), joinAt], [length - Math.min(PORTRAIT_EDGE, length / 4), joinAt]] as const;
  const stems: string[] = [];
  const leaves: string[] = [];
  for (const [edge, join] of parts) {
    const span = join - edge;
    const isCrowded = Math.abs(span) > length / 2 + 1;
    if (isCrowded) {
      const stop = join - (isFormer ? Math.sign(span) * PARTED : 0);
      stems.push(curvePath([[at(edge, 0), at(edge + span * 0.12, DIP * 1.3), at(stop - span * 0.12, DIP * 1.3), at(stop, 0)]]));
      continue;
    }
    const twists = Math.max(1, Math.round(Math.abs(span) / TWIST));
    const steps = twists * 8;
    const reach = isFormer ? Math.max(0, 1 - PARTED / Math.max(1, Math.abs(span))) : 1;
    for (const side of [1, -1]) {
      stems.push(
        linePath(
          Array.from({ length: steps + 1 }, (_, step) => {
            const position = (step / steps) * reach;
            return at(edge + span * position, side * TWIST_HEIGHT * Math.sin(Math.PI * twists * position));
          }),
        ),
      );
    }
    const angle = Math.atan2(dy, dx);
    for (let twist = 1; !isFormer && twist < twists; twist += 1) {
      const along = edge + (span * twist) / twists;
      leaves.push(leafPath(at(along, -3), angle - 1.05, 0.58), leafPath(at(along, 3), angle + 2.1, 0.58));
    }
  }
  const [x, y] = at(joinAt, 0);
  return { stem: stems.join(''), leaves: leaves.join(''), join: [round(x), round(y)] };
}
