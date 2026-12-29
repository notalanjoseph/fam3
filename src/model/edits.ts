import { privacyChange } from './privacy.ts';
import { isLineage } from './tree-index.ts';
import type {
  FamilyTree,
  LifeEvent,
  ParentLink,
  ParentType,
  Partnership,
  PartnershipType,
  Person,
} from './types.ts';

/** Changes to a record, where undefined removes the field. The id never changes. */
export type Changes<T> = { [K in keyof Omit<T, 'id'>]?: T[K] | undefined };

function change<T extends { id: string }>(items: T[], id: string, changes: Changes<T>): T[] {
  return items.map((item) => {
    if (item.id !== id) return item;
    const entries = Object.entries({ ...item, ...changes }).filter(([, value]) => value !== undefined);
    return Object.fromEntries(entries) as unknown as T;
  });
}

function without<T extends { id: string }>(items: T[], id: string): T[] {
  return items.filter((item) => item.id !== id);
}

/** Drops empty parts, and the whole event when nothing is left. */
export function tidyEvent({ date, place }: LifeEvent): LifeEvent | undefined {
  const trimmed = place?.trim();
  if (!date && !trimmed) return undefined;
  return { ...(date && { date }), ...(trimmed && { place: trimmed }) };
}

export function createPerson(displayName: string, details: Partial<Person> = {}): Person {
  return {
    lifeStatus: 'unknown',
    ...(details.lifeStatus === 'living' && { privateFields: ['birth'] }),
    ...details,
    id: crypto.randomUUID(),
    displayName: displayName.trim(),
  };
}

/** The first person added becomes the one shown when the app opens. */
export function addPerson(tree: FamilyTree, person: Person): FamilyTree {
  return { ...tree, startPersonId: tree.startPersonId ?? person.id, people: [...tree.people, person] };
}

/** Marking someone as living makes their full birth date private, which can then be changed. */
export function updatePerson(tree: FamilyTree, id: string, changes: Changes<Person>): FamilyTree {
  const person = tree.people.find((candidate) => candidate.id === id);
  if (!person) return tree;
  const isAlive = changes.lifeStatus !== undefined && changes.lifeStatus !== 'deceased';
  const startsLiving = changes.lifeStatus === 'living' && person.lifeStatus !== 'living';
  return {
    ...tree,
    people: change(tree.people, id, {
      ...(startsLiving && privacyChange(person, 'birth', true)),
      ...changes,
      ...(isAlive && { death: undefined }),
    }),
  };
}

/** Also removes the person's parent links and partnerships. */
export function removePerson(tree: FamilyTree, id: string): FamilyTree {
  const { startPersonId, ...rest } = tree;
  return {
    ...rest,
    ...(startPersonId !== undefined && startPersonId !== id && { startPersonId }),
    people: without(tree.people, id),
    parentLinks: tree.parentLinks.filter((link) => link.parentId !== id && link.childId !== id),
    partnerships: tree.partnerships.filter((partnership) => !partnership.partnerIds.includes(id)),
  };
}

export function updateParentLink(tree: FamilyTree, id: string, changes: Changes<ParentLink>): FamilyTree {
  const defaults = changes.type === undefined ? {} : privateByDefault(changes.type);
  return { ...tree, parentLinks: change(tree.parentLinks, id, { ...defaults, ...changes }) };
}

export function removeParentLink(tree: FamilyTree, id: string): FamilyTree {
  return { ...tree, parentLinks: without(tree.parentLinks, id) };
}

export function updatePartnership(tree: FamilyTree, id: string, changes: Changes<Partnership>): FamilyTree {
  return { ...tree, partnerships: change(tree.partnerships, id, changes) };
}

export function removePartnership(tree: FamilyTree, id: string): FamilyTree {
  return { ...tree, partnerships: without(tree.partnerships, id) };
}

/** Adoption is private unless someone chooses to show it. */
function privateByDefault(type: ParentType): { private?: true } {
  return type === 'adoptive' ? { private: true } : {};
}

export type NewRelative =
  | { kind: 'parent'; type: ParentType; marriedToId?: string }
  | { kind: 'child'; type: ParentType; otherParentId?: string }
  | { kind: 'sibling'; type: ParentType; parentIds: string[] }
  | {
      kind: 'partner';
      type: PartnershipType;
      /** Children of the first person who also become the partner's children. */
      childIds?: string[];
      /** Without this, each child is linked in the same way as to the first person. */
      childLinkType?: ParentType;
    };

/**
 * The person's own children who have no second parent recorded.
 * Children already linked to `partnerId` in any way are left out.
 */
export function childrenWithOneParent(tree: FamilyTree, personId: string, partnerId?: string): string[] {
  const ownLinks = tree.parentLinks.filter((link) => link.parentId === personId && isLineage(link.type));
  return ownLinks
    .map((link) => link.childId)
    .filter(
      (childId) =>
        !tree.parentLinks.some(
          (link) =>
            link.childId === childId &&
            link.parentId !== personId &&
            (isLineage(link.type) || link.parentId === partnerId),
        ),
    );
}

/** Connects a new or existing person to `anchorId`, all as one edit. */
export function addRelative(
  tree: FamilyTree,
  anchorId: string,
  relative: NewRelative,
  person: Person,
): FamilyTree {
  const parentLinks: ParentLink[] = [];
  const partnerships: Partnership[] = [];
  const link = (parentId: string, childId: string, type: ParentType) =>
    parentLinks.push({ id: crypto.randomUUID(), parentId, childId, type, ...privateByDefault(type) });
  const pair = (first: string, second: string, type: PartnershipType) =>
    partnerships.push({ id: crypto.randomUUID(), partnerIds: [first, second], type });

  switch (relative.kind) {
    case 'parent':
      link(person.id, anchorId, relative.type);
      if (relative.marriedToId !== undefined) pair(relative.marriedToId, person.id, 'marriage');
      break;
    case 'child':
      link(anchorId, person.id, relative.type);
      if (relative.otherParentId !== undefined) link(relative.otherParentId, person.id, relative.type);
      break;
    case 'sibling':
      for (const parentId of relative.parentIds) link(parentId, person.id, relative.type);
      break;
    case 'partner':
      pair(anchorId, person.id, relative.type);
      for (const childId of relative.childIds ?? []) {
        const original = tree.parentLinks.find(
          (candidate) =>
            candidate.parentId === anchorId && candidate.childId === childId && isLineage(candidate.type),
        );
        if (!original) continue;
        const type = relative.childLinkType ?? original.type;
        parentLinks.push({
          id: crypto.randomUUID(),
          parentId: person.id,
          childId,
          type,
          ...(relative.childLinkType && privateByDefault(relative.childLinkType)),
          ...(original.private && { private: true }),
        });
      }
      break;
  }

  const exists = tree.people.some(({ id }) => id === person.id);
  const base = exists ? tree : addPerson(tree, person);
  return {
    ...base,
    parentLinks: [...base.parentLinks, ...parentLinks],
    partnerships: [...base.partnerships, ...partnerships],
  };
}
