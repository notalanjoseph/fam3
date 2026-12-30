import { leafPath, linePath, taper } from '../src/ui/rococo/curves.ts';
import type { Point } from '../src/ui/rococo/curves.ts';

/** Draws the tree on the loading screen. Branches and roots grow towards scattered points, as real ones seek light and water. */
const GROUND = 520;
const CENTRE = 400;
const STEP = 6;
const TWIG = 0.42;

interface Shoot {
  at: Point;
  parent?: Shoot;
  children: Shoot[];
  radius: number;
}

/** Repeatable chance, so that every build draws the same tree. */
function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const distance = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

function sprout(parent: Shoot, at: Point): Shoot {
  const shoot: Shoot = { at, parent, children: [], radius: 0 };
  parent.children.push(shoot);
  return shoot;
}

/** Extends the shoots towards the nearest targets until every target is reached. `pull` bends them up or down. */
function grow(shoots: Shoot[], targets: Point[], pull: number, reach: number, spacing: number, random: () => number): void {
  const nearest = targets.map((target) => ({ target, shoot: shoots[0]!, gap: Infinity }));
  let open = nearest;
  let fresh = shoots;
  for (let round = 0; round < 160 && fresh.length > 0 && open.length > 0; round += 1) {
    for (const entry of open) {
      for (const shoot of fresh) {
        const gap = distance(entry.target, shoot.at);
        if (gap < entry.gap) Object.assign(entry, { shoot, gap });
      }
    }
    open = open.filter(({ gap }) => gap > spacing);
    const pulls = new Map<Shoot, Point>();
    for (const { target, shoot, gap } of open) {
      if (gap > reach) continue;
      const [x, y] = pulls.get(shoot) ?? [0, 0];
      pulls.set(shoot, [x + (target[0] - shoot.at[0]) / gap, y + (target[1] - shoot.at[1]) / gap]);
    }
    fresh = [];
    for (const [shoot, [x, y]] of pulls) {
      const length = Math.hypot(x, y) || 1;
      const [dx, dy] = [x / length + (random() - 0.5) * 1.5, y / length + pull + (random() - 0.5) * 1.5];
      const size = Math.hypot(dx, dy) || 1;
      const at: Point = [shoot.at[0] + (dx / size) * STEP, shoot.at[1] + (dy / size) * STEP];
      if (shoot.children.some((child) => distance(child.at, at) < STEP * 0.3)) continue;
      fresh.push(sprout(shoot, at));
    }
  }
}

/** Adds short curved twigs along the thin branches. */
function addTwigs(start: Shoot, share: number, random: () => number): void {
  const all = [start];
  for (const shoot of all) all.push(...shoot.children);
  for (const shoot of all) {
    const { parent } = shoot;
    if (!parent || shoot.children.length > 1 || random() > share) continue;
    let heading = Math.atan2(shoot.at[1] - parent.at[1], shoot.at[0] - parent.at[0]) + (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.6);
    const bend = (random() - 0.5) * 0.35;
    let tip = shoot;
    for (let steps = 4 + Math.floor(random() * 5); steps > 0; steps -= 1) {
      heading += bend;
      tip = sprout(tip, [tip.at[0] + Math.cos(heading) * STEP * 0.8, tip.at[1] + Math.sin(heading) * STEP * 0.8]);
    }
  }
}

/** Each branch is as strong as all the twigs it carries. */
function thicken(shoot: Shoot, power: number): number {
  const carried = shoot.children.reduce((sum, child) => sum + thicken(child, power) ** power, 0);
  shoot.radius = Math.max(TWIG, carried ** (1 / power));
  return shoot.radius;
}

/** Splits the tree into long limbs, each following its thickest continuation. */
function limbsFrom(start: Shoot): Shoot[][] {
  const limbs: Shoot[][] = [];
  const starts: Shoot[][] = [[start]];
  for (let limb = starts.pop(); limb; limb = starts.pop()) {
    for (let tip = limb.at(-1)!; tip.children.length > 0; tip = limb.at(-1)!) {
      const [main, ...others] = [...tip.children].sort((a, b) => b.radius - a.radius);
      for (const other of others) starts.push([tip, other]);
      limb.push(main!);
    }
    // Very short stubs look like thorns.
    if (limb.length > 3) limbs.push(limb);
  }
  return limbs;
}

function smooth(points: Point[]): Point[] {
  let line = points;
  for (let pass = 0; pass < 3; pass += 1) {
    line = line.map((point, i): Point => {
      const [before, after] = [line[i - 1], line[i + 1]];
      return before && after ? [(before[0] + 2 * point[0] + after[0]) / 4, (before[1] + 2 * point[1] + after[1]) / 4] : point;
    });
  }
  return line;
}

/** Writes each point as its distance from the one before, to one decimal place, which makes a much smaller file. */
function brief(path: string): string {
  let [x, y] = [0, 0];
  let opening: Point = [0, 0];
  return path.replace(/([MLCZ])([^MLCZ]*)/g, (_, command: string, list: string) => {
    // Closing a shape returns to where it began.
    if (command === 'Z') {
      [x, y] = opening;
      return 'z';
    }
    const numbers = list.trim().split(/[\s,]+/).map((value) => Math.round(Number(value) * 10));
    const [startX, startY] = [x, y];
    const steps = numbers.map((value, i) => String((value - (i % 2 === 0 ? startX : startY)) / 10));
    [x, y] = numbers.slice(-2) as Point;
    if (command === 'M') opening = [x, y];
    return command.toLowerCase() + steps.map((step, i) => (i > 0 && !step.startsWith('-') ? ` ${step}` : step)).join('');
  });
}

function drawLimbs(limbs: Shoot[][], random: () => number): { wood: string; twigs: string; bark: string } {
  const wood: string[] = [];
  const twigs: string[] = [];
  const bark: string[] = [];
  for (const limb of limbs) {
    const points = smooth(limb.map(({ at }) => at));
    // A side branch leaves its parent at its own width, not at the width of the parent.
    const radii = limb.map(({ radius }, i) => (i === 0 && limb[1] ? Math.min(radius, limb[1].radius * 1.25) : radius));
    const radiusAt = (position: number) => radii[Math.round(position * (radii.length - 1))]!;
    if (Math.max(...radii) < 0.75) {
      twigs.push(linePath(points));
      continue;
    }
    wood.push(taper(points, (position) => radiusAt(position) * 2));
    // Broken lines along the thicker limbs, like the strokes of an engraving.
    const thick = radii.filter((radius) => radius > 2.2).length;
    for (let across = -0.85; thick > 4 && across < 0.9; across += 1.5 / radii[0]! + 0.06) {
      for (let from = Math.floor(random() * 5); from < thick - 3; ) {
        const to = Math.min(thick, from + 4 + Math.floor(random() * 14));
        const stroke = points.slice(from, to).map(([x, y], i): Point => {
          const at = from + i;
          const [a, b] = [points[Math.max(0, at - 1)]!, points[Math.min(points.length - 1, at + 1)]!];
          const length = distance(a, b) || 1;
          const offset = across * radii[at]! + Math.sin(at * 0.9 + across * 9) * 0.35;
          return [x - ((b[1] - a[1]) / length) * offset, y + ((b[0] - a[0]) / length) * offset];
        });
        if (stroke.length > 2) bark.push(linePath(stroke));
        from = to + 1 + Math.floor(random() * 4);
      }
    }
  }
  return { wood: brief(wood.join('')), twigs: brief(twigs.join('')), bark: brief(bark.join('')) };
}

function scatter(count: number, random: () => number, place: (x: number, y: number) => Point | undefined): Point[] {
  const points: Point[] = [];
  while (points.length < count) {
    const point = place(random() * 2 - 1, random() * 2 - 1);
    if (point) points.push(point);
  }
  return points;
}

const LEAVES = ['#A9BA94', '#C3CFB0', '#D9B4B0', '#C9BBD6', '#D8C08C'];

export function drawLoadingTree(): string {
  const random = chance(29);

  const base: Shoot = { at: [CENTRE, GROUND], children: [], radius: 0 };
  const trunk = [base];
  for (let i = 1; i <= 20; i += 1) {
    trunk.push(sprout(trunk.at(-1)!, [CENTRE + Math.sin(i / 5) * 6 - i * 0.2, GROUND - i * STEP * 0.92]));
  }
  // The crown is a broad dome made of overlapping rounds, with gaps of sky between them.
  const rounds = [[400, 170, 170, 130], [240, 245, 150, 105], [560, 240, 155, 110], [130, 310, 85, 60], [672, 305, 85, 62], [400, 290, 200, 70]];
  const crown = scatter(3000, random, (x, y) => {
    const [cx, cy, rx, ry] = rounds[Math.floor(random() * rounds.length)]! as [number, number, number, number];
    return x * x + y * y < 1 ? [cx + x * rx, cy + y * ry] : undefined;
  });
  grow(trunk.slice(11), crown, -0.06, 70, 15, random);
  for (const shoot of trunk.slice(12)) for (const child of shoot.children) if (!trunk.includes(child)) addTwigs(child, 0.3, random);
  thicken(base, 1.86);
  const branches = limbsFrom(base);
  for (const [i, shoot] of trunk.entries()) shoot.radius *= 1 + 0.9 * Math.exp(-i / 3);

  const roots = [-171, -152, -124, -92, -61, -31, -9].map((degrees, i) => {
    const angle = (-degrees * Math.PI) / 180;
    const start: Shoot = { at: [CENTRE + Math.cos(angle) * 9, GROUND - 9], children: [], radius: 0 };
    const seeds = [start];
    for (let step = 1; step <= 9; step += 1) {
      const [x, y] = seeds.at(-1)!.at;
      seeds.push(sprout(seeds.at(-1)!, [x + Math.cos(angle) * STEP, y + Math.sin(angle) * STEP * 0.8 + 1.6 + Math.sin(step + i)]));
    }
    return seeds;
  });
  const soil = scatter(1500, random, (x, y) => {
    const depth = Math.abs(y);
    return x * x + depth * depth < 1 && random() > Math.abs(x) * 0.5 ? [CENTRE + x * 330, GROUND + 22 + depth * 205] : undefined;
  });
  grow(roots.flatMap((seeds) => seeds.slice(5)), soil, 0.06, 64, 14, random);
  for (const [start] of roots) {
    addTwigs(start!.children[0]!, 0.1, random);
    thicken(start!, 1.8);
    // Roots swell where they meet the trunk.
    let shoot = start;
    for (let i = 0; shoot && i < 12; i += 1, shoot = shoot.children[0]) shoot.radius *= 1 + 0.8 * Math.exp(-i / 4);
  };

  const above = drawLimbs(branches, random);
  const below = drawLimbs(roots.flatMap(([start]) => limbsFrom(start!)), random);

  const leaves = LEAVES.map((): string[] => []);
  for (const limb of branches) {
    for (const [i, { at, radius, parent }] of limb.entries()) {
      if (i === 0 || radius > 1.5 || !parent || random() < 0.12) continue;
      const heading = Math.atan2(at[1] - parent.at[1], at[0] - parent.at[0]);
      const side = random() < 0.5 ? -1 : 1;
      // Neighbouring leaves share a colour, so that the crown shades gently from one pastel to the next.
      const tint = Math.sin(at[0] / 95 + 1) + Math.cos(at[1] / 70) + (random() - 0.5) * 2.2;
      const colour = tint > 1.35 ? 2 : tint > 0.75 ? 4 : tint > -0.35 ? 0 : tint > -1.3 ? 1 : 3;
      leaves[colour]!.push(leafPath(at, heading + side * (0.4 + random() * 0.8), 0.42 + random() * 0.32).replace(/M[^M]*$/, ''));
    }
  }

  const ground = Array.from({ length: 34 }, () => {
    const across = (random() + random() - 1) * 250;
    const y = GROUND + 3 + random() * 11;
    const half = 8 + random() * 30 * (1 - Math.abs(across) / 260);
    return linePath([[CENTRE + across - half, y], [CENTRE + across, y - 0.8], [CENTRE + across + half, y]]);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 20 760 750" width="760" height="750">
<defs><linearGradient id="w" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="${GROUND}"><stop offset="0" stop-color="#C9B8A2"/><stop offset="1" stop-color="#B09A82"/></linearGradient><linearGradient id="r" gradientUnits="userSpaceOnUse" x1="0" y1="${GROUND}" x2="0" y2="750"><stop offset="0" stop-color="#B09A82"/><stop offset="1" stop-color="#D3BE95"/></linearGradient></defs>
<path d="${brief(ground.join(''))}" fill="none" stroke="#C6A66B" stroke-width=".8" stroke-linecap="round" opacity=".7"/>
<g fill="none" stroke-width=".9" stroke-linecap="round"><path d="${below.twigs}" stroke="url(#r)"/><path d="${above.twigs}" stroke="url(#w)"/></g>
<path d="${below.wood}" fill="url(#r)"/><path d="${above.wood}" fill="url(#w)"/>
<g fill="none" stroke="#8C7660" stroke-width=".6" stroke-linecap="round" opacity=".6"><path d="${below.bark}"/><path d="${above.bark}"/></g>
${leaves.map((paths, i) => `<path d="${brief(paths.join(''))}" fill="${LEAVES[i]}" opacity=".88"/>`).join('\n')}
</svg>
`;
}
