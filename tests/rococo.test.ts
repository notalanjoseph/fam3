import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import type { Line } from '../src/layout/family-lines.ts';
import { drawTwine, drawVine } from '../src/ui/rococo/vines.ts';

const read = (name: string) => readFile(new URL(`../static/${name}`, import.meta.url), 'utf8');

/** Colour variables from the first block with the given start. */
function colours(css: string, start: string, isDark = false): Map<string, string> {
  const from = css.indexOf(start);
  const block = css.slice(from, css.indexOf('--branch-own', from) > 0 ? undefined : css.indexOf('}', from));
  const found = new Map<string, string>();
  for (const [, name, light, dark, plain] of block.matchAll(/--([\w-]+): (?:light-dark\((#\w{6}), (#\w{6})\)|(#\w{6}));/g)) {
    found.set(name!, (plain ?? (isDark ? dark : light))!);
  }
  return found;
}

function contrast(first: string, second: string): number {
  const brightness = (colour: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const value = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [dark, light] = [brightness(first), brightness(second)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

describe('theme colours', () => {
  const check = (theme: Map<string, string>, front: string[], back: string[], least: number) => {
    for (const one of front) {
      for (const other of back) {
        const ratio = contrast(theme.get(one)!, theme.get(other)!);
        assert.ok(ratio >= least, `${one} on ${other} is only ${ratio.toFixed(2)}`);
      }
    }
  };
  const LINES = ['adoptive', 'step', 'guardian', 'accent'];

  it('keeps Rococo readable', async () => {
    const theme = colours(await read('rococo.css'), "[data-theme='rococo'] {");
    const plaques = [...theme.keys()].filter((name) => name.startsWith('branch-'));
    assert.equal(plaques.length, 5);
    check(theme, ['text'], ['bg', 'surface', 'notice', 'deceased', ...plaques], 4.5);
    check(theme, ['muted', 'accent', 'danger'], ['bg', 'surface'], 4.5);
    check(theme, ['on-accent'], ['accent'], 4.5);
    check(theme, ['vine', ...LINES], ['bg', 'surface'], 3);
  });

  it('keeps Classic readable in light and dark', async () => {
    const css = await read('style.css');
    for (const isDark of [false, true]) {
      const theme = colours(css, ':root {', isDark);
      check(theme, ['text', 'muted', 'accent', 'danger'], ['bg', 'surface'], 4.5);
      check(theme, ['on-accent'], ['accent'], 4.5);
      check(theme, ['muted', ...LINES], ['bg', 'surface'], 3);
    }
  });
});

describe('rococo vines', () => {
  const vine = (style: Line['style'], to: number): Line => ({
    key: `${style}${to}`, style, points: [[100, 58], [100, 222], [to, 222], [to, 258]],
  });
  const ends = (path: string) => {
    const numbers = path.match(/-?[\d.]+/g)!.map(Number);
    return [numbers.slice(0, 2), numbers.slice(-2)];
  };

  it('joins the couple to the child, near or far', () => {
    for (const to of [-900, 40, 95, 100, 104, 130, 1500]) {
      const { stem, leaves } = drawVine(vine('biological', to));
      assert.equal(/NaN|Infinity/.test(stem + leaves), false);
      assert.deepEqual(ends(stem), [[100, 58], [to, 266]]);
      assert.notEqual(leaves, '');
    }
  });

  it('keeps other kinds of link plain, and beside the main vine', () => {
    for (const style of ['adoptive', 'step', 'guardian'] as const) {
      const { stem, leaves } = drawVine(vine(style, 300));
      assert.equal(leaves, '');
      assert.notEqual(ends(stem)[0]![0], 100);
    }
  });

  it('places the flower where the children begin', () => {
    const twine = (line: Partial<Line>) =>
      drawTwine({ key: 'a+b', style: 'partner', points: [[400, 58], [70, 58]], ...line });
    assert.deepEqual(twine({ joinX: 235 }).join, [235, 58]);
    assert.deepEqual(twine({ joinX: 312 }).join, [312, 58]);
    assert.equal(twine({ style: 'former', joinX: 235 }).leaves, '');
    for (const points of [[[0, 0], [0, 0]], [[10, 0], [10, 300]], [[0, 0], [30, 5]]] as Line['points'][]) {
      const { stem, leaves } = twine({ points });
      assert.equal(/NaN|Infinity/.test(stem + leaves), false);
    }
  });
});
