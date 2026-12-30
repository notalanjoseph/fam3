import { mkdir, writeFile } from 'node:fs/promises';
import { drawRisingSpray, drawTrailingSpray } from './flowers.ts';
import { flow, taper } from '../src/ui/rococo/curves.ts';
import type { Point } from '../src/ui/rococo/curves.ts';

/** Draws the picture files of the Rococo theme. Sizes match the portrait cards in static/rococo.css. */
const INK = '#8A6A2F';
const GOLD = 'url(#gold)';

const petal = (length: number, width: number) =>
  `M0 0C${-width} ${-length * 0.25} ${-width} ${-length} 0 ${-length}C${width} ${-length} ${width} ${-length * 0.25} 0 0Z`;
const ring = (count: number, path: string, fill: string, stroke: string, turn = 0) =>
  Array.from(
    { length: count },
    (_, i) => `<path d="${path}" transform="rotate(${turn + (i * 360) / count})" fill="${fill}" stroke="${stroke}" stroke-width=".6"/>`,
  ).join('');

const DEFS = `<defs>
<linearGradient id="gold" x1="0" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#EAD9AE"/><stop offset=".45" stop-color="#C6A66B"/><stop offset="1" stop-color="#A08047"/></linearGradient>
<g id="rose">${ring(5, petal(10, 7), '#E6BFBD', '#99616A')}${ring(5, petal(7, 5.2), '#D9A6A6', '#99616A', 36)}${ring(3, petal(4.4, 3.6), '#C98E92', '#99616A', 10)}<circle r="1.1" fill="#99616A"/></g>
<g id="jasmine">${ring(5, petal(7, 2.7), '#FFFDF6', INK)}<circle r="1.5" fill="#C6A66B" stroke="${INK}" stroke-width=".5"/></g>
<g id="bluet">${ring(6, petal(7, 3.2), '#B8CEDB', '#55748A')}<circle r="1.6" fill="#EAD9AE" stroke="${INK}" stroke-width=".5"/></g>
<g id="iris" stroke="#6F5A86" stroke-width=".6"><path d="M0 0C-9-3-14 2-12 10C-6 10-2 6 0 0Z" fill="#C7B9D5"/><path d="M0 0C9-3 14 2 12 10C6 10 2 6 0 0Z" fill="#C7B9D5"/><path d="M0-1C-7 5-5 13 0 15C5 13 7 5 0-1Z" fill="#B3A2C6"/><path d="M0 1C-11-3-9-13-3-15C1-10 2-5 0 1Z" fill="#DAD0E4"/><path d="M0 1C11-3 9-13 3-15C-1-10-2-5 0 1Z" fill="#DAD0E4"/><path d="M0 2V9" stroke="#C6A66B" stroke-width="1.6" stroke-linecap="round"/></g>
<g id="leaf"><path d="M0 0C4-5 11-5 17 0C11 4 4 4 0 0Z" fill="#A9BA94" stroke="#5F7048" stroke-width=".6"/><path d="M1 0H14" stroke="#5F7048" stroke-width=".5"/></g>
<g id="bud"><path d="M0 0C-4-3-4-9 0-13C4-9 4-3 0 0Z" fill="#D9A6A6" stroke="#99616A" stroke-width=".6"/><path d="M0 1C-4-1-4-4-3.6-7C-1-5 0-3 0 1C0-3 1-5 3.6-7C4-4 4-1 0 1Z" fill="#A9BA94" stroke="#5F7048" stroke-width=".5"/></g>
</defs>`;

const use = (id: string, x: number, y: number, scale = 1, angle = 0) =>
  `<use href="#${id}" transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})"/>`;
const mirrored = (content: string) => `${content}<g transform="scale(-1 1)">${content}</g>`;
const swell = (thin: number, thick: number) => (at: number) => thin + (thick - thin) * Math.sin(Math.PI * at);
const gilt = (points: Point[], thin: number, thick: number) =>
  `<path d="${taper(points, swell(thin, thick))}" fill="${GOLD}" stroke="${INK}" stroke-width=".5" stroke-linejoin="round"/>`;
const bead = ([x, y]: Point, radius: number) =>
  `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${radius}" fill="${GOLD}" stroke="${INK}" stroke-width=".5"/>`;
const scroll = (from: Point, angle: number, length: number, curvatures: number[], thick: number, end: number) => {
  const points = flow(from, angle, length, curvatures);
  return gilt(points, 0.8, thick) + bead(points.at(-1)!, end) + bead(from, end * 0.7);
};
const stem = (from: Point, angle: number, length: number, curvatures: number[]) =>
  `<path d="${taper(flow(from, angle, length, curvatures), swell(0.6, 2))}" fill="${INK}"/>`;

const picture = (box: string, content: string) => {
  const [, , width, height] = box.split(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${width}" height="${height}">${DEFS}${content}</svg>\n`;
};

const oval = (gold: string) =>
  `<g fill="none"><ellipse rx="38" ry="47" stroke="${INK}" stroke-width="5.4"/><ellipse rx="38" ry="47" stroke="${gold}" stroke-width="4.2"/><ellipse rx="38" ry="47" stroke="#FBF3DC" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="0 4.05"/></g>`;
const bow = `<g transform="translate(0 -49)" fill="${GOLD}" stroke="${INK}" stroke-width=".6">${mirrored('<path d="M0 0C5-9 17-9 15-1C13 4 5 3 0 0Z"/><path d="M1 1C5 5 7 8 13 9L10 12C5 10 2 6 0 2Z"/>')}<circle r="2.4"/></g>`;
const laurel = `<g transform="translate(0 -48)">${mirrored([0, 1, 2, 3].map((i) => use('leaf', 3 + i * 6, 2 + i * i * 0.9, 0.5, -50 + i * 22)).join(''))}</g>`;

function crest(): string {
  const hug = (from: number, to: number) =>
    Array.from({ length: 30 }, (_, i): Point => {
      const angle = ((from + ((to - from) * i) / 29) * Math.PI) / 180;
      return [43 * Math.cos(angle), 52 * Math.sin(angle)];
    });
  const half = [
    gilt(hug(-68, -6), 0.8, 4), gilt(hug(58, 4), 0.8, 4),
    scroll([43, -6], -50, 30, [0.02, 0.12, 0.42], 3, 1.8), scroll([43, 5], 50, 26, [-0.02, -0.14, -0.46], 3, 1.8),
    scroll([3, -53], -28, 40, [-0.03, 0.1, 0.42], 4, 2.2), scroll([15, -50], -6, 28, [0, -0.1, -0.4], 2.6, 1.6),
    scroll([25, 45], 30, 24, [-0.02, -0.15, -0.5], 2.8, 1.7),
    use('leaf', 45, -21, 0.75, -55), use('leaf', 46, 20, 0.7, 50), use('jasmine', 51, -1, 0.8), use('bud', 38, -38, 0.8, 48),
  ];
  const shell = [-52, -26, 0, 26, 52].map(
    (angle) => `<path d="${petal(17 - Math.abs(angle) / 12, 4.6)}" transform="translate(0 -51) rotate(${angle})" fill="${GOLD}" stroke="${INK}" stroke-width=".6"/>`,
  );
  return mirrored(half.join('')) + shell.join('') + use('rose', 0, -53, 0.62);
}

const PLAQUE = 'M9 .5H139Q140 8.5 147.5 9.5V56.5Q140 57.5 139 65.5H9Q8 57.5 .5 56.5V9.5Q8 8.5 9 .5Z';
const plaqueLine = (width: number) =>
  `<g fill="none"><path d="${PLAQUE}" stroke="${INK}" stroke-width="${width}"/><path d="${PLAQUE}" transform="translate(4.2 3.3) scale(.943 .9)" stroke="#FFFAF0" stroke-width=".9"/></g>`;

const BAND = 20;
const SIDE = 192 + 2 * BAND;
function band(): string {
  let pattern = '';
  for (let x = BAND, i = 0; i < 4; i += 1, x += 48) {
    pattern += `<path d="M${x} 10C${x + 8} 3 ${x + 16} 3 ${x + 24} 10S${x + 40} 17 ${x + 48} 10" fill="none" stroke="${INK}"/>`;
    pattern += use(i % 2 ? 'bluet' : 'rose', x + 12, 11, i % 2 ? 0.62 : 0.5) + use('jasmine', x + 36, 9, 0.6);
    pattern += use('leaf', x + 22, 9, 0.42, -40) + use('leaf', x + 26, 11, 0.42, 140) + use('leaf', x + 1, 10, 0.42, 35);
  }
  const lines = (offset: number) => `M0 ${offset}H${SIDE}M0 ${BAND - offset}H${SIDE}`;
  const strip = `<rect width="${SIDE}" height="${BAND}" fill="#EFE4CB"/><path d="${lines(1.2)}" stroke="#C6A66B" stroke-width="2"/><path d="${lines(3.4)}" stroke="${INK}" stroke-width=".5"/>${pattern}`;
  return [0, 90, 180, 270].map((angle) => `<g transform="rotate(${angle} ${SIDE / 2} ${SIDE / 2})">${strip}</g>`).join('');
}

function corner(): string {
  const lobes = (s: number) => {
    const p = (...values: number[]) => values.map((value) => (value * s).toFixed(1)).join(' ');
    return `M0 0H${p(98)}C${p(98, 14, 88, 20, 78, 20)}C${p(80, 34, 68, 42, 56, 40)}C${p(56, 50, 50, 56, 40, 56)}C${p(42, 68, 34, 80, 20, 78)}C${p(20, 88, 14, 98, 0, 98)}Z`;
  };
  const half = [
    stem([26, 20], -8, 62, [-0.02, 0.03, 0.22]), stem([44, 17], 30, 26, [0.02, 0.12, 0.4]),
    use('leaf', 40, 17, 0.7, -28), use('leaf', 54, 14, 0.7, 30), use('leaf', 62, 12, 0.6, -20),
    use('rose', 72, 10, 0.62), use('jasmine', 48, 28, 0.75), use('bud', 33, 9, 0.6, 70),
  ].join('');
  return `<path d="${lobes(1.03)}" fill="${GOLD}" stroke="${INK}" stroke-width=".6"/><path d="${lobes(0.97)}" fill="#B8CEDB" stroke="${INK}" stroke-width=".7"/><path d="${lobes(0.9)}" fill="none" stroke="#FBF6E9"/>${half}<g transform="matrix(0 1 1 0 0 0)">${half}</g><g transform="translate(23 23) rotate(-45)">${use('iris', 0, -1, 0.72)}</g>`;
}

const join = [[-4, 0, 0.8, 200], [4, 0, 0.8, -20], [-3, 0, 0.7, 140], [3, 0, 0.7, 40]]
  .map(([x, y, scale, angle]) => use('leaf', x!, y!, scale, angle))
  .join('');

export async function drawOrnaments(folder: string): Promise<void> {
  const files: Record<string, string> = {
    oval: picture('-42 -51 84 102', oval(GOLD)),
    frame: picture('-70 -64 140 120', oval(GOLD) + bow),
    'frame-laurel': picture('-70 -64 140 120', oval('#C9BBAC') + laurel),
    'frame-crest': picture('-76 -76 152 140', crest() + oval(GOLD)),
    plaque: picture('0 0 148 66', `<path d="${PLAQUE}"/>`),
    'plaque-line': picture('0 0 148 66', plaqueLine(1)),
    'plaque-line-focus': picture('0 0 148 66', plaqueLine(2.4)),
    band: picture(`0 0 ${SIDE} ${SIDE}`, band()),
    corner: picture('0 0 104 104', corner()),
    flower: picture('-20 -14 40 28', join + use('rose', 0, 0, 1.02)),
    'spray-rising': drawRisingSpray(),
    'spray-trailing': drawTrailingSpray(),
  };
  await mkdir(folder, { recursive: true });
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(`${folder}/${name}.svg`, content)));
}
