import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PORTRAIT_CARDS, WIDE_CARDS } from '../src/layout/family-lines.ts';
import { findFamilies, layoutFull } from '../src/layout/full-layout.ts';
import type { FullCard, FullLayout } from '../src/layout/full-layout.ts';
import { indexTree } from '../src/model/tree-index.ts';
import type { FamilyTree } from '../src/model/types.ts';
import { randomFamily, TreeBuilder } from './builder.ts';

for (const [name, size] of Object.entries({ wide: WIDE_CARDS, portrait: PORTRAIT_CARDS })) {
  /** Collapses every family in which one of these people is a parent. */
  const lay = (tree: FamilyTree, parents: string[] = [], start?: string) => {
    const index = indexTree(tree);
    const families = findFamilies(index).filter(({ parentIds }) => parentIds.some((id) => parents.includes(id)));
    return layoutFull(index, start, new Set(families.map(({ key }) => key)), size);
  };
  const byId = (layout: FullLayout) => new Map(layout.cards.map((card) => [card.personId, card]));
  const shown = (layout: FullLayout) => layout.cards.map((card) => card.personId).sort();

  function checkTidy(tree: FamilyTree, layout: FullLayout): void {
    const cards = byId(layout);
    assert.equal(cards.size, layout.cards.length, 'someone appears twice');
    const rows = new Map<number, FullCard[]>();
    for (const card of layout.cards) {
      assert.ok(Number.isFinite(card.x) && card.x >= 0 && card.y >= 0);
      assert.ok(card.x + size.width <= layout.width && card.y + size.height <= layout.height);
      rows.set(card.y, [...(rows.get(card.y) ?? []), card]);
    }
    for (const row of rows.values()) {
      row.sort((a, b) => a.x - b.x);
      row.slice(1).forEach((card, position) => {
        assert.ok(card.x - row[position]!.x >= size.width, `${row[position]!.personId} overlaps ${card.personId}`);
      });
    }
    const heights = [...rows.keys()].sort((a, b) => a - b);
    heights.slice(1).forEach((y, position) => assert.ok(y - heights[position]! > size.height));
    for (const { parentId, childId, type } of tree.parentLinks) {
      if (type === 'step' || type === 'guardian' || !cards.has(parentId) || !cards.has(childId)) continue;
      assert.ok(cards.get(parentId)!.y < cards.get(childId)!.y, `${parentId} is not above ${childId}`);
      assert.ok(layout.lines.some(({ key }) => key.includes(parentId) && key.endsWith(`>${childId}:${type}`)));
    }
    assert.equal(new Set(layout.lines.map(({ key }) => key)).size, layout.lines.length);
  }

  const family = () =>
    new TreeBuilder()
      .people('Gpa Gma Dad Mum MumDad Aunt Me Sis Wife WifeMum Kid Cousin Stranger')
      .parents('Dad', 'Gpa Gma').parents('Aunt', 'Gpa Gma').parents('Mum', 'MumDad')
      .parents('Me', 'Dad Mum').parents('Sis', 'Dad Mum').parents('Wife', 'WifeMum')
      .parents('Kid', 'Me Wife').parents('Cousin', 'Aunt')
      .couple('Gpa', 'Gma').couple('Dad', 'Mum').couple('Me', 'Wife').tree;

  describe(`full tree layout with ${name} cards`, () => {
    it('shows everyone once, in rows by generation', () => {
      const layout = lay(family());
      checkTidy(family(), layout);
      const cards = byId(layout);
      const sameRow = (...ids: string[]) => assert.equal(new Set(ids.map((id) => cards.get(id)!.y)).size, 1, ids.join());
      assert.equal(cards.size, 13);
      sameRow('Gpa', 'Gma', 'MumDad');
      sameRow('Dad', 'Mum', 'Aunt', 'WifeMum');
      sameRow('Me', 'Sis', 'Wife', 'Cousin');
    });

    it('keeps partners side by side', () => {
      const cards = byId(lay(family()));
      for (const [a, b] of [['Gpa', 'Gma'], ['Dad', 'Mum'], ['Me', 'Wife']] as const) {
        assert.ok(Math.abs(cards.get(a)!.x - cards.get(b)!.x) < size.width * 1.5, `${a} and ${b}`);
      }
    });

    it('hides descendants, and in-laws reached only through them', () => {
      const layout = lay(family(), ['Dad']);
      checkTidy(family(), layout);
      assert.deepEqual(shown(layout), ['Aunt', 'Cousin', 'Dad', 'Gma', 'Gpa', 'Mum', 'MumDad', 'Stranger']);
      assert.equal(layout.toggles.find(({ key }) => key === 'Dad+Mum')!.hiddenCount, 3);
      assert.deepEqual(shown(lay(family(), ['Gpa'])), ['Gma', 'Gpa', 'Stranger']);
      assert.equal(shown(lay(family(), ['Gpa', 'Dad'])).length, 3);
    });

    it('gives each couple one button, on the line to their children', () => {
      const layout = lay(family());
      assert.deepEqual(
        layout.toggles.map(({ key }) => key).sort(),
        ['Aunt', 'Dad+Mum', 'Gma+Gpa', 'Me+Wife', 'MumDad', 'WifeMum'],
      );
      const cards = byId(layout);
      const { x, y } = layout.toggles.find(({ key }) => key === 'Dad+Mum')!;
      assert.equal(x, layout.lines.find(({ key }) => key === 'Dad+Mum')!.joinX);
      const bottom = cards.get('Dad')!.y + size.height;
      assert.ok(y > bottom && y < cards.get('Me')!.y);
      assert.equal(layout.toggles.find(({ key }) => key === 'Aunt')!.x, cards.get('Aunt')!.x + size.width / 2);
    });

    it('collapses each marriage separately', () => {
      const { tree } = new TreeBuilder()
        .people('Me Ex Wife A B').parents('A', 'Me Ex').parents('B', 'Me Wife').couple('Me', 'Ex').couple('Me', 'Wife');
      const layout = layoutFull(indexTree(tree), 'Me', new Set(['Ex+Me']), size);
      checkTidy(tree, layout);
      assert.deepEqual(shown(layout), ['B', 'Ex', 'Me', 'Wife']);
    });

    it('keeps parents together when their only link is a hidden child', () => {
      const { tree } = new TreeBuilder().people('Ann Bob Kid Other').parents('Kid', 'Ann Bob').parents('Other', 'Ann');
      const layout = layoutFull(indexTree(tree), 'Ann', new Set(['Ann+Bob']), size);
      assert.deepEqual(shown(layout), ['Ann', 'Bob', 'Other']);
      const cards = byId(layout);
      assert.ok(Math.abs(cards.get('Ann')!.x - cards.get('Bob')!.x) < size.width * 1.5);
    });

    it('copes with marriages between generations and between cousins', () => {
      const { tree } = new TreeBuilder()
        .people('G A B N C X Y Z')
        .parents('A', 'G').parents('B', 'G').parents('N', 'A').parents('C', 'B N')
        .parents('X', 'A').parents('Y', 'B').parents('Z', 'X Y')
        .couple('B', 'N').couple('X', 'Y');
      checkTidy(tree, lay(tree));
    });

    it('separates the lines of different parent types', () => {
      const { tree } = new TreeBuilder().people('A B C D').parents('D', 'A B').parents('D', 'C', 'step').couple('A', 'C');
      const styles = lay(tree).lines.map((line) => line.style).sort();
      assert.deepEqual(styles.filter((style) => style === 'step'), ['step']);
    });

    it('handles empty, looped and faulty trees', () => {
      assert.deepEqual(lay(new TreeBuilder().tree).cards, []);
      const { tree } = new TreeBuilder().people('a b c').parents('a', 'b').parents('b', 'a').parents('c', 'c').couple('a', 'b');
      assert.equal(lay(tree, ['a']).cards.every((card) => Number.isFinite(card.x)), true);
      assert.equal(lay(tree).cards.length, 3);
    });

    it('stays tidy for random families, collapsed or not', () => {
      for (let seed = 1; seed <= 40; seed += 1) {
        const tree = randomFamily(seed, 5, 8);
        checkTidy(tree, lay(tree));
        checkTidy(tree, lay(tree, ['0-1', '2-3'], '4-0'));
      }
    });

    it('lays out 1,000 people quickly', () => {
      const tree = randomFamily(3, 10, 100);
      const started = performance.now();
      checkTidy(tree, lay(tree));
      const elapsed = performance.now() - started;
      assert.ok(elapsed < 3000, `took ${elapsed.toFixed(0)} ms`);
    });
  });
}
