import { flow, linePath, round, sampleCurves, taper } from '../src/ui/rococo/curves.ts';
import type { Point } from '../src/ui/rococo/curves.ts';
import { chance } from './chance.ts';

/** Draws the sprays of flowers in two corners of the Rococo theme. */
type Random = () => number;
type Colour = 'pink' | 'blue' | 'lilac';

const PETALS: Record<Colour, { deep: string; middle: string; pale: string; ink: string }> = {
  pink: { deep: '#DE9A98', middle: '#F0BDB7', pale: '#FBE4DC', ink: '#A8656A' },
  blue: { deep: '#86AFC3', middle: '#B0D0DC', pale: '#E4F0F1', ink: '#55809A' },
  lilac: { deep: '#A996C4', middle: '#CBBDDD', pale: '#EEE7F2', ink: '#77649A' },
};
const SAGE = { deep: '#8FA27C', pale: '#C2CDAF', ink: '#66785A' };
const STEM = { fill: '#A5B48F', ink: '#6C7D5E' };
const GOLD = { fill: '#E5BC62', ink: '#A67C2E' };

const DEFS = `<defs>${Object.entries(PETALS)
  .map(([name, { deep, middle, pale }]) =>
    `<radialGradient id="${name}-back" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1.06"><stop offset=".3" stop-color="${deep}"/><stop offset=".62" stop-color="${middle}"/><stop offset="1" stop-color="${pale}"/></radialGradient>` +
    `<radialGradient id="${name}-front" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1.06"><stop offset="0" stop-color="${deep}"/><stop offset=".5" stop-color="${middle}"/><stop offset=".95" stop-color="${pale}"/></radialGradient>`)
  .join('')}<linearGradient id="leaf"><stop offset="0" stop-color="${SAGE.deep}"/><stop offset="1" stop-color="${SAGE.pale}"/></linearGradient></defs>`;

/**
 * One petal, growing from its base in the direction of `turn`, in degrees from straight up.
 * The petal is drawn one unit long, so that its shading always runs from base to rim.
 */
function petal(colour: Colour, layer: 'back' | 'front', turn: number, length: number, width: number, random: Random): string {
  const { ink, pale } = PETALS[colour];
  const w = width / length;
  const vary = (amount: number) => (random() - 0.5) * amount;
  const [left, right, dip] = [w * (1 + vary(0.16)), w * (1 + vary(0.16)), 0.955 + vary(0.05)];
  const [a, b] = [0.99 + vary(0.05), 0.99 + vary(0.05)];
  const lean = vary(0.12);
  const n = (value: number) => Math.round(value * 1000) / 1000;
  const list = (...values: number[]) => values.map(n).join(' ');
  const rim = `C${list(-left * 0.96, -0.9, -left * 0.55, -a - 0.045, -left * 0.28 + lean, -a)}C${list(-left * 0.12 + lean, -a + 0.02, -0.05 + lean, -dip, lean, -dip)}C${list(0.05 + lean, -dip, right * 0.14 + lean, -b + 0.015, right * 0.3 + lean, -b)}C${list(right * 0.58, -b - 0.04, right * 0.97, -0.9, right, -0.66)}`;
  const outline = `M0 0C${list(-left * 0.35, -0.1, -left * 1.02, -0.34, -left, -0.66)}${rim}C${list(right * 1.02, -0.34, right * 0.35, -0.1, 0, 0)}Z`;
  // The rim curls over and catches the light.
  const lip = `M${list(-left, -0.66)}${rim}C${list(right * 0.93, -0.84, right * 0.6, -b + 0.05, right * 0.3 + lean, -b + 0.07)}C${list(right * 0.1 + lean, -b + 0.08, 0.04 + lean, -dip + 0.06, lean, -dip + 0.06)}C${list(-0.06 + lean, -dip + 0.06, -left * 0.12 + lean, -a + 0.08, -left * 0.3 + lean, -a + 0.065)}C${list(-left * 0.6, -a + 0.04, -left * 0.94, -0.84, -left, -0.66)}Z`;
  const veins = Array.from({ length: 11 }, (_, i) => {
    const across = (i - 5) / 5.6 + vary(0.05);
    const from = layer === 'back' ? 0.42 + random() * 0.1 : 0.14 + random() * 0.12;
    const to = 0.6 + random() * 0.26 - Math.abs(across) * 0.12;
    const side = across < 0 ? left : right;
    const at = (t: number): Point => [side * across * Math.sin(Math.min(1, t * 1.25) * 1.5) + lean * t * t, -t];
    return linePath([0, 1, 2, 3, 4].map((step) => at(from + ((to - from) * step) / 4)).map(([x, y]) => [x * length, y * length]));
  });
  return `<g transform="rotate(${round(turn)})"><g transform="scale(${round(length)})"><path d="${outline}" fill="url(#${colour}-${layer})"/><path d="${lip}" fill="${pale}" opacity=".75"/><path d="${outline}" fill="none" stroke="${ink}" stroke-width="${n(0.9 / length)}" stroke-linejoin="round" opacity=".8"/></g><path d="${veins.join('')}" fill="none" stroke="${ink}" stroke-width=".6" stroke-linecap="round" opacity=".5"/></g>`;
}

/** An open cup seen a little from the side: far petals, then stamens, then the near petals. */
function flower(colour: Colour, [x, y]: Point, scale: number, facing: number, random: Random): string {
  const far = [-66, 64, -38, 36, -3].map((turn) => petal(colour, 'back', turn + (random() - 0.5) * 8, 138 - Math.abs(turn) * 0.32 + random() * 10, 45 + random() * 6, random));
  const stamens = Array.from({ length: 26 }, (_, i): { path: string; tip: Point } => {
    const across = (i % 13) / 6 - 1 + (random() - 0.5) * 0.1;
    const high = 66 + Math.sqrt(1 - Math.min(1, across * across)) * (i < 13 ? 24 : 9) + random() * 7;
    const tip: Point = [across * 37, -high];
    return { path: `M${round(across * 12)} -40Q${round(across * 25)} -${round(high * 0.8)} ${round(tip[0])} ${round(tip[1])}`, tip };
  });
  const heart = `<path d="${stamens.map(({ path }) => path).join('')}" fill="none" stroke="${GOLD.ink}" stroke-width=".9" opacity=".75"/>${stamens
    .map(({ tip }) => `<ellipse cx="${round(tip[0])}" cy="${round(tip[1])}" rx="2.5" ry="3.3" transform="rotate(${round(tip[0])} ${round(tip[0])} ${round(tip[1])})" fill="${GOLD.fill}" stroke="${GOLD.ink}" stroke-width=".5"/>`)
    .join('')}`;
  const near = [-67, 66, -34, 31].map((turn) => petal(colour, 'front', turn + (random() - 0.5) * 7, 84 - Math.abs(turn) * 0.1 + random() * 6, 32 + random() * 5, random));
  const front = petal(colour, 'front', (random() - 0.5) * 8, 73, 41, random);
  const sepals = [-58, 0, 58].map((turn) => `<path d="M0 4C-6 -1 -6 -10 0 -19C6 -10 6 -1 0 4Z" transform="rotate(${turn})" fill="${STEM.fill}" stroke="${STEM.ink}" stroke-width=".8"/>`);
  return `<g transform="translate(${x} ${y}) rotate(${facing}) scale(${scale})">${far.join('')}${heart}${near.join('')}${front}${sepals.join('')}</g>`;
}

function bud(colour: Colour, [x, y]: Point, scale: number, facing: number, random: Random): string {
  const petals = [-20, 19, -2].map((turn) => petal(colour, 'front', turn, 58 + random() * 6, 17 + random() * 3, random));
  const sepals = [-30, 30, -4].map((turn) => `<path d="M0 5C-9 -2 -8 -16 1 -34C7 -18 8 -3 0 5Z" transform="rotate(${turn})" fill="${STEM.fill}" stroke="${STEM.ink}" stroke-width=".8"/>`);
  return `<g transform="translate(${x} ${y}) rotate(${facing}) scale(${scale})">${petals.join('')}${sepals.join('')}</g>`;
}

/** A long leaf that bends as it grows. The half away from the light is darker. */
function leaf(from: Point, angle: number, length: number, width: number, bends: number[], autumn = false): string {
  const spine = flow(from, angle, length, bends);
  const widthAt = (t: number) => 2.4 * (1 - t) + width * Math.sin(Math.PI * t ** 0.8) ** 1.35;
  const edge = (side: 1 | -1) => spine.map(([x, y], i): Point => {
    const [a, b] = [spine[Math.max(0, i - 1)]!, spine[Math.min(spine.length - 1, i + 1)]!];
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = i / (spine.length - 1);
    const reach = (widthAt(t) / 2) * (1 + Math.sin(t * 15 + side) * 0.05) * (side === 1 ? 1.08 : 0.92);
    return [x - ((b[1] - a[1]) / size) * reach * side, y + ((b[0] - a[0]) / size) * reach * side];
  });
  const [one, two] = [edge(1), edge(-1)];
  const half = (points: Point[]) => `${linePath([...points, ...[...spine].reverse()])}Z`;
  const veins = [6, 10, 14, 18, 22, 26, 30].flatMap((i) => [one, two].map((side) => {
    const [root, tip] = [spine[i]!, side[Math.min(39, i + 6)]!];
    const middle: Point = [(root[0] + tip[0]) / 2 + (spine[i + 3]![0] - root[0]) * 0.25, (root[1] + tip[1]) / 2 + (spine[i + 3]![1] - root[1]) * 0.25];
    return linePath([root, middle, [root[0] + (tip[0] - root[0]) * 0.86, root[1] + (tip[1] - root[1]) * 0.86]]);
  }));
  const [dark, light, ink] = autumn ? ['#E3B98B', '#F2D9B4', '#AD8455'] : [SAGE.deep, SAGE.pale, SAGE.ink];
  return `<path d="${half(one)}" fill="${dark}" opacity=".9"/><path d="${half(two)}" fill="${light}"/><path d="${linePath([...one, ...[...two].reverse()])}Z" fill="none" stroke="${ink}" stroke-width=".9" stroke-linejoin="round"/><path d="${linePath(spine)}${veins.join('')}" fill="none" stroke="${ink}" stroke-width=".6" opacity=".65"/>`;
}

/** Every leaf, side stem and tendril starts at a point along one of these. */
class Stem {
  readonly #points: Point[];
  readonly #thick: number;
  constructor(from: Point, first: Point, second: Point, to: Point, thick: number) {
    this.#points = sampleCurves([[from, first, second, to]], 40);
    this.#thick = thick;
  }
  at(position: number): Point {
    return this.#points[Math.round(position * 40)]!;
  }
  draw(): string {
    const outline = taper(this.#points, (t) => this.#thick * (1 - t * 0.45));
    return `<path d="${outline}" fill="${STEM.fill}" stroke="${STEM.ink}" stroke-width=".8"/>`;
  }
}

/** A slender gilded tendril that ends in a curl. */
function tendril(from: Point, angle: number, length: number, bends: number[], thick = 4): string {
  return `<path d="${taper(flow(from, angle, length, bends, 70), (t) => 1.2 + thick * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)))}" fill="#DCCBA2" stroke="#A98F5C" stroke-width=".7" stroke-linejoin="round"/>`;
}

const picture = (content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 700" width="700" height="700">${DEFS}${content}</svg>\n`;

/** Grows up and out of the bottom left corner. */
export function drawRisingSpray(): string {
  const random = chance(11);
  const root: Point = [-20, 715];
  const tall = new Stem(root, [40, 560], [20, 380], [122, 268], 8);
  const middle = new Stem(root, [150, 600], [170, 520], [290, 442], 9);
  const low = new Stem(root, [180, 660], [330, 690], [452, 596], 8);
  const tallSide = new Stem(tall.at(0.5), [22, 380], [16, 270], [40, 168], 4);
  const lowSide = new Stem(low.at(0.62), [420, 676], [520, 690], [606, 634], 4);
  const middleSide = new Stem(middle.at(0.62), [220, 440], [330, 350], [384, 250], 4.5);
  return picture([
    tendril(tall.at(0.3), -62, 330, [0.002, -0.004, -0.004, -0.012, -0.05, -0.1]),
    tendril(low.at(0.3), -32, 330, [0.002, 0.004, 0.002, 0.012, 0.05, 0.1]),
    tendril(middle.at(0.45), -18, 330, [-0.004, 0.002, 0.004, 0.03, 0.09], 3),
    leaf(tall.at(0.42), -52, 170, 50, [-0.006, -0.012, 0.012]),
    leaf(middle.at(0.5), 8, 200, 50, [-0.004, -0.008, 0.014]),
    leaf(tallSide.at(0.45), -132, 80, 26, [0.02, 0.012, -0.01]),
    leaf(middleSide.at(0.72), -128, 130, 36, [0.012, 0.01, -0.012]),
    leaf(middleSide.at(0.8), 4, 135, 36, [-0.012, -0.008, 0.014]),
    leaf(tall.at(0.8), -4, 150, 38, [-0.012, -0.006, 0.014], true),
    leaf(lowSide.at(0.4), 34, 100, 28, [-0.012, -0.012, 0.01], true),
    leaf(low.at(0.5), 26, 120, 34, [-0.014, -0.006, 0.01]),
    ...[tallSide, lowSide, middleSide, tall, low, middle].map((each) => each.draw()),
    bud('pink', tallSide.at(1), 0.95, 12, random),
    bud('blue', lowSide.at(1), 0.9, 60, random),
    flower('lilac', middleSide.at(1), 0.64, 24, random),
    flower('blue', tall.at(1), 0.95, 14, random),
    flower('blue', low.at(1), 0.86, 54, random),
    flower('pink', middle.at(1), 1.28, 30, random),
  ].join(''));
}

/** Hangs down and out of the top right corner. */
export function drawTrailingSpray(): string {
  const random = chance(5);
  const root: Point = [720, -15];
  const wide = new Stem(root, [560, 60], [420, 10], [316, 116], 8);
  const middle = new Stem(root, [570, 90], [540, 170], [452, 232], 9);
  const long = new Stem(root, [650, 130], [690, 300], [600, 420], 8);
  const wideSide = new Stem(wide.at(0.6), [330, 30], [220, 14], [128, 66], 4);
  const longSide = new Stem(long.at(0.62), [672, 380], [690, 500], [644, 588], 4);
  const middleSide = new Stem(middle.at(0.6), [520, 260], [440, 340], [372, 410], 4.5);
  return picture([
    tendril(wide.at(0.3), 150, 330, [0.004, 0.002, 0.004, 0.012, 0.05, 0.1]),
    tendril(long.at(0.3), 118, 330, [-0.002, -0.004, -0.002, -0.012, -0.05, -0.1]),
    tendril(middle.at(0.45), 100, 330, [0.004, -0.002, -0.004, -0.03, -0.09], 3),
    leaf(long.at(0.36), 132, 175, 50, [0.006, 0.012, -0.012]),
    leaf(middle.at(0.42), 172, 170, 46, [0.004, 0.008, -0.014]),
    leaf(wideSide.at(0.45), 214, 80, 26, [-0.02, -0.012, 0.01]),
    leaf(middleSide.at(0.72), 176, 130, 36, [-0.012, -0.01, 0.012]),
    leaf(middleSide.at(0.75), 60, 130, 36, [0.012, 0.008, -0.014]),
    leaf(wide.at(0.85), 92, 150, 38, [0.012, 0.006, -0.014], true),
    leaf(longSide.at(0.45), 40, 80, 26, [0.02, 0.012, -0.01], true),
    leaf(long.at(0.6), 28, 90, 28, [0.014, 0.01, -0.01]),
    ...[wideSide, longSide, middleSide, wide, long, middle].map((each) => each.draw()),
    bud('pink', wideSide.at(1), 0.95, -118, random),
    bud('blue', longSide.at(1), 0.9, -162, random),
    flower('lilac', middleSide.at(1), 0.64, -138, random),
    flower('blue', wide.at(1), 0.86, -122, random),
    flower('blue', long.at(1), 0.92, -140, random),
    flower('pink', middle.at(1), 1.28, -112, random),
  ].join(''));
}
