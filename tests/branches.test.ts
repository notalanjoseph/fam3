import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findBranches } from '../src/model/branches.ts';
import { indexTree } from '../src/model/tree-index.ts';
import type { FamilyTree } from '../src/model/types.ts';
import { TreeBuilder } from './builder.ts';

const branchesOf = (tree: FamilyTree, start = 'Me') => findBranches(indexTree(tree), start);

describe('family branches', () => {
  const family = () =>
    new TreeBuilder()
      .people('m:Gpa f:Gma m:Dad f:Mum f:MumMum f:Aunt m:AuntMan m:Cousin Me Sis Nephew Kid f:Wife m:WifeDad WifeKid Stranger')
      .parents('Dad', 'Gpa Gma').parents('Aunt', 'Gpa Gma').parents('Cousin', 'Aunt AuntMan').parents('Mum', 'MumMum')
      .parents('Me', 'Dad Mum').parents('Sis', 'Dad Mum').parents('Nephew', 'Sis').parents('Kid', 'Me Wife')
      .parents('Wife', 'WifeDad').parents('WifeKid', 'Wife').parents('WifeKid', 'Me', 'step')
      .couple('Me', 'Wife').couple('Aunt', 'AuntMan').couple('Dad', 'Mum');

  it('sorts people by their closest connection', () => {
    const { of, names } = branchesOf(family().tree);
    const expected = {
      own: 'Me Sis Nephew Kid',
      'first-parent': 'Dad Gpa Gma Aunt Cousin',
      'second-parent': 'Mum MumMum',
      partner: 'Wife WifeDad WifeKid',
      other: 'AuntMan Stranger',
    };
    for (const [branch, ids] of Object.entries(expected)) for (const id of ids.split(' ')) assert.equal(of(id), branch, id);
    assert.deepEqual(names.map(({ name }) => name), ["Me's own family", "Father's side", "Mother's side", "Partner's family"]);
  });

  it('puts someone related through both parents on the closer side', () => {
    const { tree } = new TreeBuilder()
      .people('Top m:Dad f:Mum Between Me').parents('Dad', 'Top').parents('Between', 'Top').parents('Mum', 'Between')
      .parents('Me', 'Dad Mum');
    const { of } = branchesOf(tree);
    assert.equal(of('Top'), 'first-parent');
    assert.equal(of('Between'), 'second-parent');
  });

  it('names sides by the parent when gender does not tell them apart', () => {
    const { tree } = new TreeBuilder().people('f:Ana f:Bea Me').parents('Me', 'Ana Bea');
    const names = branchesOf(tree).names.map(({ name }) => name);
    assert.equal(names.length, 3);
    assert.ok(names.includes("Mother's side"));
    assert.ok(names.some((name) => /^(Ana|Bea)'s side$/.test(name)));
  });

  it('copes with loops and a missing starting person', () => {
    const { tree } = new TreeBuilder().people('a b').parents('a', 'b').parents('b', 'a');
    assert.equal(branchesOf(tree, 'a').of('b'), 'own');
    assert.equal(branchesOf(tree, 'nobody').of('a'), 'other');
    assert.deepEqual(findBranches(indexTree(tree), undefined).names, []);
  });
});
