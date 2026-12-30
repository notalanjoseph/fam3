import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PORTRAIT_CARDS, WIDE_CARDS } from '../src/layout/family-lines.ts';
import { layoutFocus } from '../src/layout/focus-layout.ts';
import { formatDate, formatLifespan, searchPeople } from '../src/model/display.ts';
import { addPerson, addRelative, childrenWithOneParent, createPerson, removePerson, tidyEvent, updateParentLink, updatePerson } from '../src/model/edits.ts';
import { privacyChange, redactTree } from '../src/model/privacy.ts';
import { parseTree, serialiseTree } from '../src/model/serialise.ts';
import { indexTree } from '../src/model/tree-index.ts';
import type { Person } from '../src/model/types.ts';
import { newErrors, validateTree } from '../src/model/validate.ts';
import { findRelationships } from '../src/relationships/finder.ts';
import { exact, TreeBuilder } from './builder.ts';

describe('edits', () => {
  const start = () => new TreeBuilder().people('m:Dad f:Mum f:Me').parents('Me', 'Dad Mum').couple('Dad', 'Mum').tree;
  const relation = (tree: ReturnType<typeof start>, from: string, to: string) =>
    findRelationships(tree, from, to)[0]?.label;

  it('adds every kind of relative', () => {
    const [son, brother, husband, grandpa] = ['Son', 'Brother', 'Husband', 'Grandpa'].map((name) =>
      createPerson(name, { gender: 'male' }),
    ) as [Person, Person, Person, Person];
    let tree = addRelative(start(), 'Me', { kind: 'partner', type: 'marriage' }, husband);
    tree = addRelative(tree, 'Me', { kind: 'child', type: 'biological', otherParentId: husband.id }, son);
    tree = addRelative(tree, 'Me', { kind: 'sibling', type: 'biological', parentIds: ['Dad', 'Mum'] }, brother);
    tree = addRelative(tree, 'Dad', { kind: 'parent', type: 'biological' }, grandpa);
    assert.equal(relation(tree, 'Me', husband.id), 'husband');
    assert.equal(relation(tree, husband.id, son.id), 'son');
    assert.equal(relation(tree, 'Me', brother.id), 'brother');
    assert.equal(relation(tree, son.id, grandpa.id), 'great-grandfather');
    assert.deepEqual(validateTree(tree), []);
    assert.equal(serialiseTree(parseTree(serialiseTree(tree))), serialiseTree(tree));
  });

  describe('a new partner', () => {
    const family = () =>
      new TreeBuilder()
        .people('m:Pa f:Ex f:Aunt')
        .person('Bio', { birth: { date: exact('1980') } })
        .people('Adopted Shared Stepkid Ward')
        .parents('Bio', 'Pa').parents('Adopted', 'Pa', 'adoptive').parents('Shared', 'Pa Ex')
        .parents('Stepkid', 'Pa', 'step').parents('Ward', 'Pa', 'guardian').tree;
    const partner = createPerson('New', { gender: 'female' });
    const linksOf = (tree: ReturnType<typeof family>, parentId: string) =>
      tree.parentLinks
        .filter((link) => link.parentId === parentId)
        .map((link) => [link.childId, link.type, link.private ?? false]);

    it('is offered only children without a second parent', () => {
      const tree = family();
      assert.deepEqual(childrenWithOneParent(tree, 'Pa'), ['Bio', 'Adopted']);
      tree.parentLinks.push({ id: 'x', parentId: 'Aunt', childId: 'Bio', type: 'guardian' });
      assert.deepEqual(childrenWithOneParent(tree, 'Pa', 'Aunt'), ['Adopted']);
      assert.deepEqual(childrenWithOneParent(tree, 'Pa'), ['Bio', 'Adopted']);
    });

    it('is linked to each child in the same way, keeping privacy', () => {
      const tree = family();
      tree.parentLinks.find((link) => link.childId === 'Bio')!.private = true;
      const next = addRelative(tree, 'Pa', { kind: 'partner', type: 'marriage', childIds: ['Bio', 'Adopted'] }, partner);
      assert.deepEqual(linksOf(next, partner.id), [['Bio', 'biological', true], ['Adopted', 'adoptive', false]]);
      assert.equal(relation(next, 'Bio', partner.id), 'mother');
      assert.deepEqual(validateTree(next), []);
    });

    it('can be a step-parent, and skips unticked children', () => {
      const next = addRelative(
        family(),
        'Pa',
        { kind: 'partner', type: 'marriage', childIds: ['Bio'], childLinkType: 'step' },
        partner,
      );
      assert.deepEqual(linksOf(next, partner.id), [['Bio', 'step', false]]);
      assert.equal(relation(next, 'Bio', partner.id), 'stepmother');
      const none = addRelative(family(), 'Pa', { kind: 'partner', type: 'marriage', childIds: [] }, partner);
      assert.deepEqual(linksOf(none, partner.id), []);
      assert.equal(none.partnerships.length, 1);
    });

    it('is refused when born after a child, naming the child', () => {
      const young = createPerson('Young', { birth: { date: exact('1990') } });
      const next = addRelative(family(), 'Pa', { kind: 'partner', type: 'marriage', childIds: ['Bio'] }, young);
      const [error] = newErrors(family(), next);
      assert.equal(error?.code, 'born-before-parent');
      assert.match(error?.message ?? '', /Bio/);
    });
  });

  it('links an existing person without copying them', () => {
    const tree = start();
    const next = addRelative(tree, 'Me', { kind: 'parent', type: 'step' }, tree.people[0]!);
    assert.equal(next.people.length, 3);
  });

  it('fills in a missing gender while linking someone', () => {
    const tree = new TreeBuilder().people('Kid Pat').tree;
    const pat = tree.people[1]!;
    const next = addRelative(updatePerson(tree, 'Pat', { gender: 'female' }), 'Kid', { kind: 'parent', type: 'biological' }, pat);
    assert.equal(next.people.length, 2);
    assert.equal(relation(next, 'Kid', 'Pat'), 'mother');
  });

  it('removes a person with all their connections', () => {
    const tree = removePerson({ ...start(), startPersonId: 'Dad' }, 'Dad');
    assert.deepEqual(validateTree(tree), []);
    assert.equal(tree.startPersonId, undefined);
    assert.equal(tree.parentLinks.length, 1);
    assert.equal(tree.partnerships.length, 0);
  });

  it('removes cleared fields, and death details for the living', () => {
    let tree = updatePerson(start(), 'Me', { nickname: 'M', lifeStatus: 'deceased', death: { place: 'Home' } });
    tree = updatePerson(tree, 'Me', { nickname: undefined, lifeStatus: 'living' });
    const me = tree.people.find(({ id }) => id === 'Me')!;
    assert.deepEqual(Object.keys(me).sort(), ['displayName', 'gender', 'id', 'lifeStatus', 'privateFields']);
    assert.equal(tidyEvent({ place: '  ' }), undefined);
  });

  it('opens on the first person added', () => {
    const person = createPerson(' Me ');
    const tree = addPerson(new TreeBuilder().tree, person);
    assert.equal(tree.startPersonId, person.id);
    assert.equal(tree.people[0]?.displayName, 'Me');
  });
});

describe('privacy', () => {
  const build = () =>
    new TreeBuilder()
      .person('Ada', { gender: 'female', notes: 'secret', birth: { date: exact('1950-06-21'), place: 'Home' } })
      .person('Kid', {})
      .parents('Kid', 'Ada')
      .couple('Ada', 'Kid').tree;

  it('hides private details but keeps the year', () => {
    let tree = build();
    for (const field of ['birth', 'notes', 'gender'] as const) {
      tree = updatePerson(tree, 'Ada', privacyChange(tree.people[0]!, field, true));
    }
    const ada = redactTree(tree).people[0]!;
    assert.deepEqual(ada.birth, { date: exact('1950') });
    assert.equal(ada.notes, undefined);
    assert.equal(findRelationships(redactTree(tree), 'Kid', 'Ada').some(({ label }) => label === 'parent'), true);
    assert.equal(tree.people[0]!.notes, 'secret');
    tree = updatePerson(tree, 'Ada', privacyChange(tree.people[0]!, 'notes', false));
    assert.deepEqual(tree.people[0]!.privateFields, ['gender', 'birth']);
  });

  it('starts adoption and living birth dates as private, but lets both be shown', () => {
    let tree = updateParentLink(build(), 'Ada>Kid', { type: 'adoptive' });
    assert.equal(redactTree(tree).parentLinks[0]!.type, 'unknown');
    tree = updateParentLink(tree, 'Ada>Kid', { private: undefined });
    assert.equal(redactTree(tree).parentLinks[0]!.type, 'adoptive');
    tree = updatePerson(tree, 'Ada', { lifeStatus: 'living' });
    assert.deepEqual(tree.people[0]!.privateFields, ['birth']);
    tree = updatePerson(tree, 'Ada', privacyChange(tree.people[0]!, 'birth', false));
    tree = updatePerson(tree, 'Ada', { nickname: 'A' });
    assert.equal(tree.people[0]!.privateFields, undefined);
    assert.equal(serialiseTree(parseTree(serialiseTree(tree))), serialiseTree(tree));
  });

  it('hides the type and ending of a private partnership', () => {
    const tree = build();
    tree.partnerships[0] = { ...tree.partnerships[0]!, end: { reason: 'divorce' }, private: true };
    assert.deepEqual(Object.keys(redactTree(tree).partnerships[0]!).sort(), ['id', 'partnerIds', 'private', 'type']);
  });
});

describe('display', () => {
  it('formats dates and lifespans', () => {
    assert.equal(formatDate(exact('1950-03-02')), '2 Mar 1950');
    assert.equal(formatDate({ kind: 'about', date: '1950-03' }), 'about Mar 1950');
    assert.equal(formatDate({ kind: 'range', from: '1950', to: '1952' }), '1950 to 1952');
    const person = createPerson('A', { birth: { date: exact('1950') } });
    assert.equal(formatLifespan(person), 'born 1950');
    assert.equal(formatLifespan({ ...person, lifeStatus: 'deceased' }), 'born 1950, deceased');
    assert.equal(formatLifespan({ ...person, lifeStatus: 'deceased', death: { date: exact('2020-01') } }), '1950 to 2020');
  });

  it('searches every name', () => {
    const { tree } = new TreeBuilder()
      .person('1', { displayName: 'Mariana' })
      .person('2', { displayName: 'Zoë', nickname: 'Ana' })
      .person('3', { displayName: 'Ben', alternativeNames: [{ text: 'ബെൻ' }] });
    assert.deepEqual(searchPeople(tree, 'ana').map(({ id }) => id), ['2', '1']);
    assert.deepEqual(searchPeople(tree, 'zoe').map(({ id }) => id), ['2']);
    assert.deepEqual(searchPeople(tree, 'ബെ').map(({ id }) => id), ['3']);
    assert.deepEqual(searchPeople(tree, ' '), []);
  });
});

describe('focused view layout', () => {
  const { tree } = new TreeBuilder()
    .people('G1 G2 G3 G4 Dad Mum Step Me Sis Half Ex Wife C1 C2 C3 D1 D2 D3 D4 E1')
    .parents('Dad', 'G1 G2').parents('Mum', 'G3 G4').parents('Me', 'Dad Mum').parents('Me', 'Step', 'step')
    .parents('Sis', 'Dad Mum').parents('Half', 'Dad Step')
    .parents('C1', 'Me Ex').parents('C2', 'Me Wife').parents('C3', 'Me Wife')
    .parents('D1', 'C1').parents('D2', 'C1').parents('D3', 'C1').parents('D4', 'C3').parents('E1', 'D4')
    .couple('Dad', 'Mum', { end: { reason: 'divorce' } }).couple('Dad', 'Step').couple('Me', 'Wife');
  const index = indexTree(tree);
  const shown = (up: number, down: number) => layoutFocus(index, 'Me', up, down).cards.map((card) => card.personId);

  it('shows the chosen generations, with siblings and partners', () => {
    assert.equal(shown(2, 2).length, 19);
    assert.equal(shown(2, 2).includes('E1'), false);
    assert.equal(shown(2, 3).includes('E1'), true);
    assert.deepEqual(shown(0, 0).sort(), ['Ex', 'Half', 'Me', 'Sis', 'Wife']);
  });

  it('never overlaps cards or leaves the canvas', () => {
    for (const size of [WIDE_CARDS, PORTRAIT_CARDS]) {
      const { cards, width, height } = layoutFocus(index, 'Me', 3, 3, size);
      for (const a of cards) {
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + size.width <= width && a.y + size.height <= height);
        for (const b of cards) {
          const apart = Math.abs(a.x - b.x) >= size.width || Math.abs(a.y - b.y) >= size.height;
          assert.ok(a === b || apart, `${a.personId} overlaps ${b.personId}`);
        }
      }
      assert.equal(new Set(cards.map((card) => card.key)).size, cards.length);
    }
  });

  it('styles lines by relationship', () => {
    const styles = layoutFocus(index, 'Me', 1, 1).lines.map((line) => line.style);
    assert.equal(styles.filter((style) => style === 'step').length, 1);
    assert.equal(styles.filter((style) => style === 'former').length, 1);
    assert.equal(styles.filter((style) => style === 'partner').length, 2);
  });

  it('hangs shared children from the line between their parents', () => {
    const { tree } = new TreeBuilder()
      .people('Dad Mum Me Sis').parents('Me', 'Dad Mum').parents('Sis', 'Dad Mum').couple('Dad', 'Mum');
    for (const [focus, size] of [['Me', WIDE_CARDS], ['Dad', WIDE_CARDS], ['Me', PORTRAIT_CARDS]] as const) {
      const { cards, lines } = layoutFocus(indexTree(tree), focus, 1, 1, size);
      const cardOf = (id: string) => cards.find((card) => card.personId === id)!;
      const [dad, mum] = [cardOf('Dad'), cardOf('Mum')];
      const toChildren = lines.filter((line) => line.style === 'biological');
      assert.equal(toChildren.length, 2, 'one line for each child');
      for (const { points } of toChildren) {
        assert.deepEqual(points[0], [(dad.x + mum.x + size.width) / 2, dad.y + size.joinY]);
        assert.equal(lines.find((line) => line.style === 'partner')!.joinX, points[0]![0]);
      }
      assert.equal(new Set(toChildren.map(({ points }) => points[1]![1])).size, 1, 'one shared height');
    }
  });

  it('keeps people in the same order whoever is open', () => {
    const { tree } = new TreeBuilder()
      .people('Ann Tom Kid1 Kid2 Kid3 Zed Amy').parents('Kid1', 'Ann Tom').parents('Kid2', 'Ann Tom').parents('Kid3', 'Ann Tom')
      .parents('Zed', 'Tom').parents('Zed', 'Amy', 'step').couple('Ann', 'Tom', { end: { reason: 'divorce' } }).couple('Tom', 'Amy');
    const orderOf = (focus: string, ...ids: string[]) =>
      layoutFocus(indexTree(tree), focus, 1, 1).cards.filter(({ personId }) => ids.includes(personId))
        .sort((a, b) => a.x - b.x).map(({ personId }) => personId);
    for (const focus of ['Kid1', 'Ann', 'Tom']) assert.deepEqual(orderOf(focus, 'Ann', 'Tom'), ['Ann', 'Tom'], focus);
    // A step-parent stands after a birth parent, whatever their names.
    for (const focus of ['Zed', 'Amy', 'Tom']) assert.deepEqual(orderOf(focus, 'Amy', 'Tom'), ['Tom', 'Amy'], focus);
    for (const focus of ['Kid1', 'Kid2', 'Kid3', 'Ann']) {
      assert.deepEqual(orderOf(focus, 'Kid1', 'Kid2', 'Kid3'), ['Kid1', 'Kid2', 'Kid3'], focus);
    }
  });

  it('leaves parents and siblings in place when another sibling is opened', () => {
    const { tree } = new TreeBuilder().people('Ann Tom Kid1 Kid2 Kid3')
      .parents('Kid1', 'Ann Tom').parents('Kid2', 'Ann Tom').parents('Kid3', 'Ann Tom').couple('Ann', 'Tom');
    const positions = (focus: string) =>
      Object.fromEntries(layoutFocus(indexTree(tree), focus, 1, 1).cards.map(({ personId, x, y }) => [personId, [x, y]]));
    assert.deepEqual(positions('Kid1'), positions('Kid2'));
    assert.deepEqual(positions('Kid3'), positions('Kid2'));
  });

  it('keeps the lines of two marriages apart', () => {
    const { cards, lines } = layoutFocus(index, 'Me', 0, 1);
    const cardOf = (id: string) => cards.find((card) => card.personId === id)!;
    const startOf = (child: string) => lines.find((line) => line.key.endsWith(`:${child}:biological`))!.points;
    assert.equal(startOf('C2')[0]![0], startOf('C3')[0]![0]);
    assert.notEqual(startOf('C1')[1]![1], startOf('C2')[1]![1]);
    assert.ok(cardOf('Wife').x > startOf('C2')[0]![0]);
  });

  it('marks people who appear twice and copes with loops', () => {
    const cousins = new TreeBuilder().people('G A B X Y Z').parents('A', 'G').parents('B', 'G')
      .parents('X', 'A').parents('Y', 'B').parents('Z', 'X Y').tree;
    const repeated = layoutFocus(indexTree(cousins), 'Z', 3, 0).cards.filter((card) => card.repeated);
    assert.deepEqual(repeated.map((card) => card.personId), ['G', 'G']);
    const loop = new TreeBuilder().people('a b').parents('a', 'b').parents('b', 'a').tree;
    assert.ok(layoutFocus(indexTree(loop), 'a', 6, 6).cards.length < 10);
  });
});
