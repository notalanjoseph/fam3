import { indexTree, isFormer, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import type { FamilyTree } from '../model/types.ts';
import { kinPaths, lineageParents } from './kin.ts';
import {
  describePath,
  kinLabel,
  kinShape,
  kinTerm,
  partnerLabel,
  partnershipBetween,
  stepLabel,
} from './labels.ts';
import type { KinShape } from './labels.ts';
import { endOf, joinPaths, peopleOn, reversePath } from './path.ts';
import type { Path, Step } from './path.ts';

export type RelationshipKind =
  | 'self'
  | 'partner'
  | 'blood'
  | 'adoptive'
  | 'step'
  | 'in-law'
  | 'guardian'
  | 'other';

export interface Relationship {
  /** What the second person is to the first, such as "second cousin once removed". */
  label: string;
  kind: RelationshipKind;
  path: Path;
}

/** Breaks ties between relationships of equal distance. */
const KIND_ORDER: RelationshipKind[] = [
  'self',
  'partner',
  'blood',
  'adoptive',
  'step',
  'in-law',
  'guardian',
  'other',
];

function findKin(index: TreeIndex, fromId: string, toId: string): Relationship[] {
  return kinPaths(index, fromId, toId).map((path) => ({
    label: kinLabel(index, path),
    kind: path.steps.some((step) => step.adoptive) ? 'adoptive' : 'blood',
    path,
  }));
}

function partnerIds(index: TreeIndex, personId: string): string[] {
  return [...new Set(index.partnershipsOf(personId).map((partnership) => otherPartner(partnership, personId)))];
}

function partnerPath(fromId: string, toId: string): Path {
  return { startId: fromId, steps: [{ link: 'partner', personId: toId }] };
}

function findPartner(index: TreeIndex, fromId: string, toId: string): Relationship[] {
  if (!partnerIds(index, fromId).includes(toId)) return [];
  return [{ label: partnerLabel(index, fromId, toId), kind: 'partner', path: partnerPath(fromId, toId) }];
}

function findGuardian(index: TreeIndex, fromId: string, toId: string): Relationship[] {
  const isGuardian = (childId: string, parentId: string) =>
    index.parentLinksOf(childId).some((link) => link.type === 'guardian' && link.parentId === parentId);
  const result = (link: 'guardian' | 'ward'): Relationship => ({
    label: link,
    kind: 'guardian',
    path: { startId: fromId, steps: [{ link, personId: toId }] },
  });
  return [
    ...(isGuardian(fromId, toId) ? [result('guardian')] : []),
    ...(isGuardian(toId, fromId) ? [result('ward')] : []),
  ];
}

function parentPaths(index: TreeIndex, personId: string): Path[] {
  return lineageParents(index, personId).map((link) => ({
    startId: personId,
    steps: [{ link: 'parent', personId: link.parentId, ...(link.type === 'adoptive' && { adoptive: true }) }],
  }));
}

/** Recorded step-parents, plus the current or widowed partners of each parent. */
function stepParentPaths(index: TreeIndex, personId: string): Path[] {
  const recorded = index
    .parentLinksOf(personId)
    .filter((link) => link.type === 'step')
    .map((link): Path => ({ startId: personId, steps: [{ link: 'step-parent', personId: link.parentId }] }));

  const parents = parentPaths(index, personId);
  const excluded = new Set([personId, ...parents.map(endOf)]);
  const inferred = parents.flatMap((path) =>
    index
      .partnershipsOf(endOf(path))
      .filter((partnership) => !isFormer(partnership))
      .map((partnership) => joinPaths(path, partnerPath(endOf(path), otherPartner(partnership, endOf(path))))),
  );
  return [...recorded, ...inferred].filter((path) => !excluded.has(endOf(path)));
}

/** Step-parents and step-grandparents who are not also ancestors by descent. */
function stepAncestors(index: TreeIndex, personId: string): { path: Path; up: number }[] {
  const parents = parentPaths(index, personId);
  const stepParents = stepParentPaths(index, personId);
  const grandparents = new Set(parents.flatMap((path) => parentPaths(index, endOf(path)).map(endOf)));
  const known = new Set([personId, ...parents.map(endOf), ...grandparents]);

  const stepGrandparents = [
    ...parents.flatMap((path) => stepParentPaths(index, endOf(path)).map((next) => joinPaths(path, next))),
    ...stepParents.flatMap((path) => parentPaths(index, endOf(path)).map((next) => joinPaths(path, next))),
  ];
  return [
    ...stepParents.map((path) => ({ path, up: 1 })),
    ...stepGrandparents.map((path) => ({ path, up: 2 })),
  ].filter(({ path }) => !known.has(endOf(path)));
}

function findStep(index: TreeIndex, fromId: string, toId: string): Relationship[] {
  const found: Relationship[] = [];
  const add = (path: Path, shape: KinShape) => {
    // A path that doubles back describes someone's own family, not a step relationship.
    if (new Set(peopleOn(path)).size !== path.steps.length + 1) return;
    found.push({ label: stepLabel(index, shape, toId), kind: 'step', path });
  };

  for (const { path, up } of stepAncestors(index, fromId)) {
    if (endOf(path) === toId) add(path, { up, down: 0 });
  }
  for (const { path, up } of stepAncestors(index, toId)) {
    if (endOf(path) === fromId) add(reversePath(path), { up: 0, down: up });
  }

  const fromParents = new Set(lineageParents(index, fromId).map((link) => link.parentId));
  if (lineageParents(index, toId).some((link) => fromParents.has(link.parentId))) return found;
  const siblingPaths = (childId: string, otherId: string): Path[] =>
    stepParentPaths(index, childId).flatMap((path) =>
      parentPaths(index, otherId)
        .filter((other) => endOf(other) === endOf(path))
        .map((other) => joinPaths(path, reversePath(other))),
    );
  for (const path of siblingPaths(fromId, toId)) add(path, { up: 1, down: 1 });
  for (const path of siblingPaths(toId, fromId)) add(reversePath(path), { up: 1, down: 1 });
  return found;
}

/** Only relatives with an everyday in-law term. Everyone else is described by their path. */
function inLawTerm(shape: KinShape, base: string): string | undefined {
  const { up, down } = shape;
  if (up === 0 || down === 0 || (up === 1 && down === 1)) return `${base}-in-law`;
  if (up === 1 || down === 1) return `${base} by marriage`;
  return undefined;
}

function findInLaws(index: TreeIndex, fromId: string, toId: string): Relationship[] {
  const found: Relationship[] = [];
  const toGender = index.people.get(toId)?.gender;
  const add = (path: Path, shape: KinShape, a: string, b: string) => {
    const partnership = partnershipBetween(index, a, b);
    if (partnership?.type !== 'marriage' && partnership?.type !== 'civil-union') return;
    if (new Set(peopleOn(path)).size !== path.steps.length + 1) return;
    const label = inLawTerm(shape, kinTerm(shape, toGender));
    if (!label) return;
    found.push({ label: isFormer(partnership) ? `former ${label}` : label, kind: 'in-law', path });
  };

  // A partner's descendants are children or stepchildren, so they are not in-laws.
  for (const partnerId of partnerIds(index, fromId)) {
    for (const path of kinPaths(index, partnerId, toId)) {
      const shape = kinShape(path);
      if (shape.up > 0) add(joinPaths(partnerPath(fromId, partnerId), path), shape, fromId, partnerId);
    }
  }
  // Likewise, an ancestor's partner is another ancestor or a step-parent.
  for (const partnerId of partnerIds(index, toId)) {
    for (const path of kinPaths(index, fromId, partnerId)) {
      const shape = kinShape(path);
      if (shape.down > 0) add(joinPaths(path, partnerPath(partnerId, toId)), shape, partnerId, toId);
    }
  }
  return found;
}

function neighbours(index: TreeIndex, personId: string): Step[] {
  const parents = index.parentLinksOf(personId).map((link): Step => {
    if (link.type === 'step') return { link: 'step-parent', personId: link.parentId };
    if (link.type === 'guardian') return { link: 'guardian', personId: link.parentId };
    return { link: 'parent', personId: link.parentId, ...(link.type === 'adoptive' && { adoptive: true }) };
  });
  const children = index.childLinksOf(personId).map((link): Step => {
    if (link.type === 'step') return { link: 'step-child', personId: link.childId };
    if (link.type === 'guardian') return { link: 'ward', personId: link.childId };
    return { link: 'child', personId: link.childId, ...(link.type === 'adoptive' && { adoptive: true }) };
  });
  const partners = partnerIds(index, personId).map((id): Step => ({ link: 'partner', personId: id }));
  return [...partners, ...parents, ...children];
}

/** The shortest connection of any kind, for people with no everyday relationship term. */
function findShortestPath(index: TreeIndex, fromId: string, toId: string): Relationship[] {
  const arrivals = new Map<string, { step: Step; previousId: string }>();
  const queue = [fromId];
  for (const personId of queue) {
    if (personId === toId) break;
    for (const step of neighbours(index, personId)) {
      if (step.personId === fromId || arrivals.has(step.personId)) continue;
      arrivals.set(step.personId, { step, previousId: personId });
      queue.push(step.personId);
    }
  }
  const steps: Step[] = [];
  for (let at = arrivals.get(toId); at; at = arrivals.get(at.previousId)) steps.unshift(at.step);
  if (steps.length === 0) return [];
  const path = { startId: fromId, steps };
  return [{ label: describePath(index, path), kind: 'other', path }];
}

/**
 * Explains what the second person is to the first, closest relationship first.
 * Each label appears once, with its shortest path. The list is empty if they are not connected.
 */
export function findRelationships(tree: FamilyTree, fromId: string, toId: string): Relationship[] {
  const index = indexTree(tree);
  if (!index.people.has(fromId) || !index.people.has(toId)) return [];
  if (fromId === toId) return [{ label: 'same person', kind: 'self', path: { startId: fromId, steps: [] } }];

  const found = [
    ...findPartner(index, fromId, toId),
    ...findKin(index, fromId, toId),
    ...findStep(index, fromId, toId),
    ...findInLaws(index, fromId, toId),
    ...findGuardian(index, fromId, toId),
  ];
  if (found.length === 0) return findShortestPath(index, fromId, toId);

  found.sort(
    (a, b) =>
      a.path.steps.length - b.path.steps.length || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
  );
  const labels = new Set<string>();
  return found.filter(({ label }) => !labels.has(label) && labels.add(label));
}
