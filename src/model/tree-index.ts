import type { FamilyTree, ParentLink, ParentType, Partnership, Person } from './types.ts';

/** Fast lookups over a tree. Build a new one after each change to the tree. */
export interface TreeIndex {
  people: ReadonlyMap<string, Person>;
  /** Every parent link in which the person is the child. */
  parentLinksOf(personId: string): readonly ParentLink[];
  /** Every parent link in which the person is the parent. */
  childLinksOf(personId: string): readonly ParentLink[];
  partnershipsOf(personId: string): readonly Partnership[];
}

/** Links that carry ancestry. Step-parents and guardians do not. */
export function isLineage(type: ParentType): boolean {
  return type === 'biological' || type === 'adoptive' || type === 'unknown';
}

export function otherPartner(partnership: Partnership, personId: string): string {
  const [first, second] = partnership.partnerIds;
  return first === personId ? second : first;
}

/** A partnership ended by death still counts, so a widow's husband remains her husband. */
export function isFormer(partnership: Partnership): boolean {
  return partnership.end !== undefined && partnership.end.reason !== 'death';
}

function append<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Links that point to missing people are left out; validation reports them. */
export function indexTree(tree: FamilyTree): TreeIndex {
  const people = new Map(tree.people.map((person) => [person.id, person]));
  const parentLinks = new Map<string, ParentLink[]>();
  const childLinks = new Map<string, ParentLink[]>();
  const partnerships = new Map<string, Partnership[]>();

  for (const link of tree.parentLinks) {
    if (!people.has(link.parentId) || !people.has(link.childId)) continue;
    append(parentLinks, link.childId, link);
    append(childLinks, link.parentId, link);
  }
  for (const partnership of tree.partnerships) {
    const [first, second] = partnership.partnerIds;
    if (first === second || !people.has(first) || !people.has(second)) continue;
    append(partnerships, first, partnership);
    append(partnerships, second, partnership);
  }

  return {
    people,
    parentLinksOf: (id) => parentLinks.get(id) ?? [],
    childLinksOf: (id) => childLinks.get(id) ?? [],
    partnershipsOf: (id) => partnerships.get(id) ?? [],
  };
}
