import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { indexTree } from '../src/model/tree-index.ts';
import { validateTree } from '../src/model/validate.ts';
import type { FamilyTree } from '../src/model/types.ts';
import { findRelationships } from '../src/relationships/finder.ts';
import { kinPaths } from '../src/relationships/kin.ts';
import { kinShape } from '../src/relationships/labels.ts';
import { endOf, peopleOn } from '../src/relationships/path.ts';
import { TreeBuilder } from './builder.ts';

const labels = (tree: FamilyTree, from: string, to: string) =>
  findRelationships(tree, from, to).map((relationship) => relationship.label);

/** Checks what each second person is to the first. */
function expectAll(tree: FamilyTree, expected: [from: string, to: string, ...labels: string[]][]): void {
  for (const [from, to, ...wanted] of expected) {
    assert.deepEqual(labels(tree, from, to), wanted, `${to} is ${from}'s`);
  }
}

/** Four generations, with Me at the centre. */
function family(): TreeBuilder {
  return new TreeBuilder()
    .people('m:Greatgrandpa f:Greatgrandma m:Grandpa f:Grandma m:Greatuncle')
    .people('m:Dad f:Mum f:Aunt m:AuntHusband m:Me f:Sister f:Wife m:SisterHusband')
    .people('m:Cousin f:CousinWife m:CousinWifeBrother f:CousinWifeMum m:Son f:SonWife f:Granddaughter')
    .people('f:Niece m:CousinSon m:SecondCousin m:GreatuncleSon f:WifeMum m:WifeBrother Kid')
    .parents('Grandpa', 'Greatgrandpa Greatgrandma').parents('Greatuncle', 'Greatgrandpa Greatgrandma')
    .parents('Dad', 'Grandpa Grandma').parents('Aunt', 'Grandpa Grandma')
    .parents('Me', 'Dad Mum').parents('Sister', 'Dad Mum').parents('Kid', 'Dad Mum')
    .parents('Cousin', 'Aunt AuntHusband').parents('CousinSon', 'Cousin CousinWife')
    .parents('CousinWife', 'CousinWifeMum').parents('CousinWifeBrother', 'CousinWifeMum')
    .parents('GreatuncleSon', 'Greatuncle').parents('SecondCousin', 'GreatuncleSon')
    .parents('Son', 'Me Wife').parents('Granddaughter', 'Son SonWife').parents('Niece', 'Sister SisterHusband')
    .parents('Wife', 'WifeMum').parents('WifeBrother', 'WifeMum')
    .couple('Greatgrandpa', 'Greatgrandma').couple('Grandpa', 'Grandma').couple('Dad', 'Mum')
    .couple('Aunt', 'AuntHusband').couple('Me', 'Wife').couple('Sister', 'SisterHusband')
    .couple('Cousin', 'CousinWife').couple('Son', 'SonWife');
}

describe('relatives by descent', () => {
  const { tree } = family();

  it('uses a valid sample family', () => assert.deepEqual(validateTree(tree), []));

  it('names direct relatives', () => {
    expectAll(tree, [
      ['Me', 'Me', 'same person'],
      ['Me', 'Dad', 'father'],
      ['Me', 'Mum', 'mother'],
      ['Me', 'Grandma', 'grandmother'],
      ['Me', 'Greatgrandpa', 'great-grandfather'],
      ['Son', 'Greatgrandpa', 'great-great-grandfather'],
      ['Granddaughter', 'Greatgrandma', '3× great-grandmother'],
      ['Me', 'Son', 'son'],
      ['Me', 'Granddaughter', 'granddaughter'],
      ['Grandpa', 'Granddaughter', 'great-great-granddaughter'],
    ]);
  });

  it('names collateral relatives', () => {
    expectAll(tree, [
      ['Me', 'Sister', 'sister'],
      ['Me', 'Kid', 'sibling'],
      ['Me', 'Aunt', 'aunt'],
      ['Me', 'Greatuncle', 'great-uncle'],
      ['Son', 'Greatuncle', 'great-great-uncle'],
      ['Me', 'Niece', 'niece'],
      ['Aunt', 'Son', 'great-nephew'],
      ['Me', 'Cousin', 'first cousin'],
      ['Me', 'CousinSon', 'first cousin once removed'],
      ['Granddaughter', 'Cousin', 'first cousin twice removed'],
      ['Me', 'SecondCousin', 'second cousin'],
      ['Granddaughter', 'SecondCousin', 'second cousin twice removed'],
    ]);
  });
});

describe('partners and in-laws', () => {
  const { tree } = family();

  it('names in-laws in both directions', () => {
    expectAll(tree, [
      ['Me', 'Wife', 'wife'],
      ['Wife', 'Me', 'husband'],
      ['Me', 'WifeMum', 'mother-in-law'],
      ['WifeMum', 'Me', 'son-in-law'],
      ['Me', 'WifeBrother', 'brother-in-law'],
      ['Me', 'SisterHusband', 'brother-in-law'],
      ['Me', 'SonWife', 'daughter-in-law'],
      ['Me', 'AuntHusband', 'uncle by marriage'],
      ['AuntHusband', 'Me', 'nephew by marriage'],
      ['Wife', 'Grandpa', 'grandfather-in-law'],
    ]);
  });

  it('describes distant connections by their path', () => {
    expectAll(tree, [
      ['Me', 'CousinWife', "first cousin's wife"],
      ['Me', 'CousinWifeBrother', "first cousin's wife's brother"],
      ['Wife', 'SisterHusband', "husband's sister's husband"],
    ]);
  });

  it('distinguishes former, widowed and unmarried partners', () => {
    const { tree } = new TreeBuilder()
      .people('m:A f:Ex f:ExMum f:Late f:LateMum f:Friend f:FriendMum f:Child X')
      .parents('Ex', 'ExMum').parents('Late', 'LateMum').parents('Friend', 'FriendMum').parents('Child', 'A Ex')
      .couple('A', 'Ex', { end: { reason: 'divorce' } })
      .couple('A', 'Late', { end: { reason: 'death' } })
      .couple('A', 'Friend', { type: 'partnership' })
      .couple('A', 'X', { type: 'civil-union' });
    expectAll(tree, [
      ['A', 'Ex', 'former wife'],
      ['A', 'ExMum', 'former mother-in-law'],
      ['A', 'Late', 'wife'],
      ['A', 'LateMum', 'mother-in-law'],
      ['A', 'Friend', 'partner'],
      ['A', 'FriendMum', "partner's mother"],
      ['A', 'X', 'civil partner'],
    ]);
  });

  it('prefers a current partnership when a couple remarried', () => {
    const { tree } = new TreeBuilder().people('m:A f:B').couple('A', 'B', { end: { reason: 'divorce' } });
    tree.partnerships.push({ id: 'again', partnerIds: ['B', 'A'], type: 'marriage' });
    expectAll(tree, [['A', 'B', 'wife']]);
  });

  it('describes parents who were never partners through their child', () => {
    const { tree } = new TreeBuilder().people('m:A f:B m:C').parents('C', 'A B');
    expectAll(tree, [['A', 'B', "son's mother"]]);
  });
});

describe('half, step, adoptive and guardian relatives', () => {
  const { tree } = new TreeBuilder()
    .people('m:Dad f:Mum f:Stepmum m:StepmumDad m:Exhusband f:Me m:Half f:Stepsis m:Stepsisson m:Mystery m:Myson')
    .parents('Me', 'Dad Mum').parents('Half', 'Dad Stepmum').parents('Stepsis', 'Stepmum Exhusband')
    .parents('Stepmum', 'StepmumDad').parents('Stepsisson', 'Stepsis').parents('Mystery', 'Dad')
    .parents('Myson', 'Me')
    .couple('Dad', 'Mum', { end: { reason: 'divorce' } }).couple('Dad', 'Stepmum')
    .couple('Stepmum', 'Exhusband', { end: { reason: 'divorce' } });

  it('names half relatives only when both parents are known', () => {
    expectAll(tree, [
      ['Me', 'Half', 'half-brother'],
      ['Myson', 'Half', 'half-uncle'],
      ['Me', 'Mystery', 'brother'],
    ]);
  });

  it('infers step relatives from marriages', () => {
    expectAll(tree, [
      ['Me', 'Stepmum', 'stepmother'],
      ['Stepmum', 'Me', 'stepdaughter'],
      ['Me', 'Stepsis', 'stepsister'],
      ['Stepsis', 'Me', 'stepsister'],
      ['Half', 'Stepsis', 'half-sister'],
      ['Me', 'StepmumDad', 'step-grandfather'],
      ['StepmumDad', 'Me', 'step-granddaughter'],
      ['Stepmum', 'Myson', 'step-grandson'],
      ['Half', 'Mum', "father's former wife"],
    ]);
  });

  it('uses recorded step-parents without a partnership', () => {
    const { tree } = new TreeBuilder().people('m:S f:C m:D').parents('C', 'S', 'step').parents('D', 'S');
    expectAll(tree, [['C', 'S', 'stepfather'], ['S', 'C', 'stepdaughter'], ['C', 'D', 'stepbrother'], ['D', 'C', 'stepsister']]);
  });

  it('names adoptive relatives and guardians', () => {
    const { tree } = new TreeBuilder()
      .people('m:G m:P f:Birthmum f:Adopted m:Own f:Guard')
      .parents('P', 'G').parents('Own', 'P').parents('Adopted', 'P', 'adoptive')
      .parents('Adopted', 'Birthmum').parents('Adopted', 'Guard', 'guardian');
    expectAll(tree, [
      ['Adopted', 'P', 'adoptive father'],
      ['P', 'Adopted', 'adoptive daughter'],
      ['Adopted', 'Birthmum', 'mother'],
      ['Own', 'Adopted', 'adoptive sister'],
      ['Adopted', 'G', 'grandfather by adoption'],
      ['Adopted', 'Guard', 'guardian'],
      ['Guard', 'Adopted', 'ward'],
    ]);
  });
});

describe('people related in several ways', () => {
  it('lists married cousins closest first', () => {
    const { tree } = new TreeBuilder()
      .people('m:G f:H m:A m:B m:X f:Y f:Z')
      .parents('A', 'G H').parents('B', 'G H').parents('X', 'A').parents('Y', 'B').parents('Z', 'X Y')
      .couple('X', 'Y');
    expectAll(tree, [
      ['X', 'Y', 'wife', 'first cousin'],
      ['X', 'B', 'father-in-law', 'uncle'],
      ['X', 'Z', 'daughter', 'first cousin once removed'],
      ['Z', 'G', 'great-grandfather'],
    ]);
  });

  it('reports a grandparent who adopted', () => {
    const { tree } = new TreeBuilder().people('f:G f:M m:C').parents('M', 'G').parents('C', 'M').parents('C', 'G', 'adoptive');
    expectAll(tree, [['C', 'G', 'adoptive mother', 'grandmother']]);
  });

  it('returns nothing for strangers or unknown ids', () => {
    const { tree } = new TreeBuilder().people('a b');
    expectAll(tree, [['a', 'b'], ['a', 'ghost']]);
  });
});

/** A small repeatable random generator, so a failure can be reproduced. */
function randomiser(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * limit);
  };
}

function randomFamily(seed: number, generations: number, size: number): FamilyTree {
  const random = randomiser(seed);
  const builder = new TreeBuilder();
  for (let generation = 0; generation < generations; generation += 1) {
    for (let place = 0; place < size; place += 1) {
      const id = `${generation}-${place}`;
      builder.person(id, { gender: random(2) === 0 ? 'female' : 'male' });
      if (generation === 0) continue;
      const first = random(size);
      const second = (first + 1 + random(size - 1)) % size;
      const type = random(8) === 0 ? 'adoptive' : 'biological';
      builder.parents(id, `${generation - 1}-${first} ${generation - 1}-${second}`, type);
      if (random(2) === 0) builder.couple(`${generation - 1}-${first}`, `${generation - 1}-${second}`);
    }
  }
  return builder.tree;
}

describe('random families', () => {
  it('always gives real, non-repeating paths that work in both directions', () => {
    for (let seed = 1; seed <= 15; seed += 1) {
      const tree = randomFamily(seed, 4, 5);
      const parents = new Set(tree.parentLinks.map((link) => `${link.parentId}>${link.childId}`));
      const partners = new Set(tree.partnerships.flatMap(({ partnerIds: [a, b] }) => [`${a}+${b}`, `${b}+${a}`]));
      for (const { id: from } of tree.people) {
        for (const { id: to } of tree.people) {
          const found = findRelationships(tree, from, to);
          assert.equal(found.length > 0, findRelationships(tree, to, from).length > 0);
          for (const { path, label } of found) {
            const people = peopleOn(path);
            assert.equal(path.startId, from);
            assert.equal(endOf(path), to);
            assert.equal(new Set(people).size, people.length, `${label} repeats a person`);
            path.steps.forEach((step, position) => {
              const previous = people[position]!;
              const real =
                step.link === 'parent' ? parents.has(`${step.personId}>${previous}`)
                : step.link === 'child' ? parents.has(`${previous}>${step.personId}`)
                : partners.has(`${previous}+${step.personId}`);
              assert.ok(real, `${label}: ${previous} to ${step.personId} is not a real link`);
            });
          }
        }
      }
    }
  });

  it('misses no relationship that an exhaustive search finds', () => {
    let compared = 0;
    for (let seed = 1; seed <= 15; seed += 1) {
      const tree = randomFamily(seed, 5, 4);
      const index = indexTree(tree);
      const climbs = (id: string): string[][] => [
        [id],
        ...index.parentLinksOf(id).flatMap((link) => climbs(link.parentId).map((rest) => [id, ...rest])),
      ];
      for (const { id: from } of tree.people) {
        for (const { id: to } of tree.people) {
          if (from === to) continue;
          const expected = new Set<string>();
          for (const up of climbs(from)) {
            for (const down of climbs(to)) {
              const shared = up.filter((id) => down.includes(id));
              if (shared.length === 1 && up.at(-1) === shared[0] && down.at(-1) === shared[0]) {
                expected.add(`${up.length - 1},${down.length - 1}`);
              }
            }
          }
          const found = new Set(
            kinPaths(index, from, to).map((path) => `${kinShape(path).up},${kinShape(path).down}`),
          );
          assert.deepEqual([...found].sort(), [...expected].sort(), `seed ${seed}: ${from} to ${to}`);
          compared += expected.size;
        }
      }
    }
    assert.ok(compared > 1000);
  });

  it('finishes even when faulty data contains a loop', () => {
    const { tree } = new TreeBuilder().people('a b c d').parents('a', 'b').parents('b', 'c').parents('c', 'a').parents('d', 'a');
    for (const from of 'abcd') for (const to of 'abcd') findRelationships(tree, from, to);
  });

  it('stays quick with 1,000 people and many shared ancestors', () => {
    const tree = randomFamily(7, 10, 100);
    const started = performance.now();
    for (let place = 0; place < 20; place += 1) findRelationships(tree, `9-${place}`, `9-${place + 40}`);
    const average = (performance.now() - started) / 20;
    assert.ok(average < 500, `took ${average.toFixed(0)} ms on average`);
  });
});
