import { isLineage, otherPartner } from './tree-index.ts';
import type { TreeIndex } from './tree-index.ts';
import { PARENT_TYPES } from './types.ts';
import type { Person } from './types.ts';

/** Which part of the family someone belongs to, seen from the tree's starting person. */
export type Branch = 'own' | 'first-parent' | 'second-parent' | 'partner' | 'other';

export interface Branches {
  of: (personId: string) => Branch;
  /** A name for each branch that has anyone in it, except people outside every branch. */
  names: { branch: Branch; name: string }[];
}

/** Everyone descended from these people, including themselves. */
function descendants(index: TreeIndex, ids: readonly string[]): Set<string> {
  const found = new Set(ids);
  for (const id of found) {
    for (const link of index.childLinksOf(id)) if (isLineage(link.type)) found.add(link.childId);
  }
  return found;
}

/** Steps to each blood relative: up through ancestors, then down through their descendants. */
function relativeDistances(index: TreeIndex, startId: string): Map<string, number> {
  const distances = new Map([[startId, 0]]);
  const queue = [{ id: startId, isAncestor: true }];
  const ancestors = new Set([startId]);
  for (const { id, isAncestor } of queue) {
    const next = distances.get(id)! + 1;
    if (isAncestor) {
      for (const { parentId, type } of index.parentLinksOf(id)) {
        if (!isLineage(type) || ancestors.has(parentId)) continue;
        ancestors.add(parentId);
        if (!distances.has(parentId)) distances.set(parentId, next);
        queue.push({ id: parentId, isAncestor: true });
      }
    }
    for (const { childId, type } of index.childLinksOf(id)) {
      if (!isLineage(type) || distances.has(childId)) continue;
      distances.set(childId, next);
      queue.push({ id: childId, isAncestor: false });
    }
  }
  return distances;
}

/** Puts a father first and a mother second. Anyone else fills the place that is left. */
function pairParents(parents: readonly Person[]): [Person | undefined, Person | undefined] {
  const father = parents.find(({ gender }) => gender === 'male');
  const mother = parents.find(({ gender }) => gender === 'female');
  const rest = parents.filter((parent) => parent !== father && parent !== mother);
  const first = father ?? rest.shift();
  return [first, mother ?? rest.shift()];
}

/**
 * Sorts people into branches: the starting person's own family, each parent's side, and the partner's family.
 * Someone related through several branches belongs to the closest one.
 */
export function findBranches(index: TreeIndex, startId: string | undefined): Branches {
  const branches = new Map<string, Branch>();
  const start = startId === undefined ? undefined : index.people.get(startId);
  if (!start) return { of: () => 'other', names: [] };

  const parents = index
    .parentLinksOf(start.id)
    .filter(({ type }) => isLineage(type))
    .toSorted((a, b) => PARENT_TYPES.indexOf(a.type) - PARENT_TYPES.indexOf(b.type))
    .map(({ parentId }) => index.people.get(parentId)!);
  const siblings = parents.flatMap(({ id }) =>
    index.childLinksOf(id).filter(({ type }) => isLineage(type)).map(({ childId }) => childId),
  );
  for (const id of descendants(index, [start.id, ...siblings])) branches.set(id, 'own');

  const [first, second] = pairParents([...new Set(parents)]);
  const coParents = index
    .childLinksOf(start.id)
    .filter(({ type }) => isLineage(type))
    .flatMap(({ childId }) => index.parentLinksOf(childId))
    .filter(({ type, parentId }) => isLineage(type) && parentId !== start.id)
    .map(({ parentId }) => parentId);
  const partners = index.partnershipsOf(start.id).map((partnership) => otherPartner(partnership, start.id));
  const roots: [Branch, string][] = [
    ...(first ? [['first-parent', first.id] as [Branch, string]] : []),
    ...(second ? [['second-parent', second.id] as [Branch, string]] : []),
    ...[...new Set([...partners, ...coParents])].map((id): [Branch, string] => ['partner', id]),
  ];

  const closest = new Map<string, number>();
  for (const [branch, rootId] of roots) {
    for (const [id, distance] of relativeDistances(index, rootId)) {
      if (branches.get(id) === 'own' || distance >= (closest.get(id) ?? Infinity)) continue;
      closest.set(id, distance);
      branches.set(id, branch);
    }
  }

  const sideOf = (parent: Person | undefined, gender: string, word: string) =>
    parent?.gender === gender ? `${word}'s side` : `${parent?.displayName}'s side`;
  const names: Branches['names'] = [
    { branch: 'own', name: `${start.displayName}'s own family` },
    { branch: 'first-parent', name: sideOf(first, 'male', 'Father') },
    { branch: 'second-parent', name: sideOf(second, 'female', 'Mother') },
    { branch: 'partner', name: "Partner's family" },
  ];
  const used = new Set(branches.values());
  return { of: (id) => branches.get(id) ?? 'other', names: names.filter(({ branch }) => used.has(branch)) };
}
