import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dateBounds, definitelyBefore } from '../src/model/dates.ts';
import { findLikelyDuplicates, normaliseName } from '../src/model/duplicates.ts';
import { NewerFormatError, parseTree, serialiseTree, TreeFormatError } from '../src/model/serialise.ts';
import type { FamilyTree, FuzzyDate, Person } from '../src/model/types.ts';
import { newErrors, validateTree } from '../src/model/validate.ts';
import { exact, TreeBuilder } from './builder.ts';

const NOW = new Date(2026, 5, 15);
const born = (date: string): Partial<Person> => ({ birth: { date: exact(date) } });
const died = (date: string): Partial<Person> => ({ lifeStatus: 'deceased', death: { date: exact(date) } });
const codes = (tree: FamilyTree) => validateTree(tree, NOW).map((issue) => `${issue.severity}:${issue.code}`);

describe('dates', () => {
  it('covers the whole of a partial date', () => {
    assert.deepEqual(dateBounds(exact('1950')), { earliest: 19500101, latest: 19501231 });
    assert.deepEqual(dateBounds(exact('1952-02')), { earliest: 19520201, latest: 19520229 });
  });

  it('rejects dates that do not exist', () => {
    for (const date of ['1951-02-29', '1900-02-29', '1950-13', '1950-04-31', '50', '1950-1-1', '0000', '']) {
      assert.equal(dateBounds(exact(date)), undefined, date);
    }
    assert.equal(dateBounds({ kind: 'range', from: '1960', to: '1950' }), undefined);
  });

  it('only orders dates that cannot overlap', () => {
    const before = (a: FuzzyDate, b: FuzzyDate) => definitelyBefore(dateBounds(a)!, dateBounds(b)!);
    assert.equal(before(exact('1950'), exact('1951')), true);
    assert.equal(before(exact('1950'), exact('1950-06')), false);
    assert.equal(before({ kind: 'about', date: '1950' }, exact('1953')), false);
    assert.equal(before({ kind: 'before', date: '1950' }, exact('1951')), true);
    assert.equal(before({ kind: 'after', date: '1950' }, exact('1990')), false);
  });
});

describe('saving and loading', () => {
  const build = () =>
    new TreeBuilder()
      .person('b', { ...born('1950'), privateFields: ['birth'], photo: 'photos/b.jpg' })
      .person('a', { alternativeNames: [{ text: 'അമ്മു', description: 'Malayalam script' }] })
      .person('c')
      .parents('c', 'a b')
      .couple('a', 'b', { end: { reason: 'divorce', date: { kind: 'range', from: '1980', to: '1982' } } }).tree;

  it('survives a round trip', () => {
    const text = serialiseTree(build());
    assert.equal(serialiseTree(parseTree(text)), text);
    assert.deepEqual(parseTree(text).partnerships, build().partnerships);
  });

  it('gives the same text whatever the order', () => {
    const tree = build();
    const shuffled = { ...tree, people: tree.people.toReversed(), parentLinks: tree.parentLinks.toReversed() };
    assert.equal(serialiseTree(shuffled), serialiseTree(tree));
  });

  it('refuses data from a newer app', () => {
    assert.throws(() => parseTree('{"formatVersion": 2, "somethingNew": []}'), NewerFormatError);
  });

  it('reports every fault in malformed data', () => {
    const bad = {
      formatVersion: 1,
      people: [{ id: 'a', displayName: 5, lifeStatus: 'asleep', photo: 'photos/../family.json', extra: 1 }],
      parentLinks: {},
      partnerships: [{ id: 'p', partnerIds: ['a'], type: 'marriage', start: { date: exact('1950-02-30') } }],
    };
    assert.throws(
      () => parseTree(JSON.stringify(bad)),
      (error) => error instanceof TreeFormatError && error.problems.length === 7,
    );
    for (const text of ['', 'null', '[]', '{}', '{"formatVersion": 0}']) {
      assert.throws(() => parseTree(text), TreeFormatError, text);
    }
  });
});

describe('validation', () => {
  it('accepts an ordinary family', () => {
    const { tree } = new TreeBuilder()
      .person('Ada', { ...born('1950'), ...died('2020'), gender: 'female' })
      .person('Ben', { ...born('1948'), lifeStatus: 'living' })
      .person('Cas', born('1975-03-02'))
      .parents('Cas', 'Ada Ben')
      .couple('Ada', 'Ben', { start: { date: exact('1970') } });
    assert.deepEqual(codes(tree), []);
  });

  const cases: [string, TreeBuilder, string[]][] = [
    ['blank names', new TreeBuilder().person('a', { displayName: ' ' }), ['error:missing-name']],
    ['repeated ids', new TreeBuilder().people('a a'), ['error:duplicate-id']],
    ['missing people', new TreeBuilder().people('a').parents('a', 'ghost'), ['error:missing-person']],
    ['future births', new TreeBuilder().person('a', born('2027')), ['error:future-date']],
    ['death before birth', new TreeBuilder().person('a', { ...born('1950'), ...died('1940') }), ['error:death-before-birth']],
    ['death details for the living', new TreeBuilder().person('a', { ...died('2000'), lifeStatus: 'living' }), ['error:death-without-status']],
    ['very long lives', new TreeBuilder().person('a', { ...born('1850'), lifeStatus: 'living' }), ['warning:unusual-lifespan']],
    ['self parents', new TreeBuilder().people('a').parents('a', 'a'), ['error:self-parent']],
    ['repeated parents', new TreeBuilder().people('a b').parents('a', 'b').parents('a', 'b', 'step'), ['error:duplicate-id', 'error:duplicate-parent']],
    ['three biological parents', new TreeBuilder().people('a b c d').parents('a', 'b c d'), ['error:too-many-biological-parents']],
    ['ancestor loops', new TreeBuilder().people('a b c d').parents('a', 'b').parents('b', 'c').parents('c', 'a').parents('d', 'a'), ['error:own-ancestor']],
    ['children older than a parent', new TreeBuilder().person('p', born('1950')).person('c', born('1940')).parents('c', 'p'), ['error:born-before-parent']],
    ['adoptees older than a parent', new TreeBuilder().person('p', born('1950')).person('c', born('1940')).parents('c', 'p', 'adoptive'), ['warning:born-before-parent']],
    ['very young parents', new TreeBuilder().person('p', born('1950')).person('c', born('1955')).parents('c', 'p'), ['warning:unusual-parent-age']],
    ['birth long after a parent died', new TreeBuilder().person('p', { ...born('1920'), ...died('1950') }).person('c', born('1953')).parents('c', 'p'), ['warning:born-after-parent-death']],
    ['self partners', new TreeBuilder().people('a').couple('a', 'a'), ['error:self-partner']],
    ['partnerships that end first', new TreeBuilder().people('a b').couple('a', 'b', { start: { date: exact('1990') }, end: { reason: 'divorce', date: exact('1980') } }), ['error:partnership-ends-before-start']],
    ['partnerships before birth', new TreeBuilder().person('a', born('1990')).people('b').couple('a', 'b', { start: { date: exact('1980') } }), ['error:partnership-before-birth']],
    ['partnerships after death', new TreeBuilder().person('a', died('1970')).people('b').couple('a', 'b', { start: { date: exact('1980') } }), ['warning:partnership-after-death']],
  ];
  for (const [name, builder, expected] of cases) {
    it(`reports ${name}`, () => assert.deepEqual(codes(builder.tree), expected));
  }

  it('names only the people inside a loop', () => {
    const { tree } = new TreeBuilder().people('top a b below').parents('a', 'b top').parents('b', 'a').parents('below', 'a');
    assert.deepEqual(validateTree(tree, NOW)[0]?.subjectIds.toSorted(), ['a', 'b']);
  });

  it('allows a father who died shortly before the birth', () => {
    const { tree } = new TreeBuilder()
      .person('p', { ...born('1920'), ...died('1950-01-10'), gender: 'male' })
      .person('c', born('1950-08-01'))
      .parents('c', 'p');
    assert.deepEqual(codes(tree), []);
  });

  it('does not treat uncertain dates as impossible', () => {
    const { tree } = new TreeBuilder()
      .person('p', { birth: { date: { kind: 'about', date: '1950' } } })
      .person('c', { birth: { date: { kind: 'before', date: '1970' } } })
      .parents('c', 'p');
    assert.deepEqual(codes(tree), []);
  });

  it('allows marriages between relatives and step-parent loops', () => {
    const { tree } = new TreeBuilder()
      .people('g a b x y')
      .parents('a', 'g').parents('b', 'g').parents('x', 'a').parents('y', 'b')
      .couple('x', 'y')
      .parents('g', 'x', 'step');
    assert.deepEqual(codes(tree), []);
  });

  it('blocks only the errors an edit introduces', () => {
    const before = new TreeBuilder().person('a', born('2030')).people('b').tree;
    const link = { id: 'l', parentId: 'b', childId: 'b', type: 'biological' as const };
    const after = { ...before, parentLinks: [link] };
    assert.deepEqual(newErrors(before, before, NOW), []);
    assert.deepEqual(newErrors(before, after, NOW).map((issue) => issue.code), ['self-parent']);
  });
});

describe('likely duplicates', () => {
  const { tree } = new TreeBuilder()
    .person('1', { displayName: 'José Marín', ...born('1950') })
    .person('2', { displayName: 'Grandma', givenName: 'Edith', birthName: 'Hollow' })
    .person('3', { displayName: 'Ann' });
  const matches = (displayName: string, details: Partial<Person> = {}) =>
    findLikelyDuplicates(tree, { id: 'new', displayName, lifeStatus: 'unknown', ...details }).map((p) => p.id);

  it('ignores accents, case and one typing mistake', () => {
    assert.deepEqual(matches('jose marin'), ['1']);
    assert.deepEqual(matches('Jose Martin'), ['1']);
    assert.deepEqual(matches('Joe Martin'), []);
  });

  it('uses birth names but keeps short names strict', () => {
    assert.deepEqual(matches('Edith Hollow'), ['2']);
    assert.deepEqual(matches('Anne'), []);
  });

  it('rules out people born at different times', () => {
    assert.deepEqual(matches('Jose Marin', born('1980')), []);
  });

  it('keeps vowel signs in Indic scripts', () => {
    assert.notEqual(normaliseName('മിനി'), normaliseName('മനു'));
  });
});
