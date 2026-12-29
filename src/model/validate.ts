import { dateBounds, definitelyBefore, maxYearsBetween, minYearsBetween } from './dates.ts';
import type { DateBounds } from './dates.ts';
import { indexTree, isLineage } from './tree-index.ts';
import type { TreeIndex } from './tree-index.ts';
import type { FamilyTree, FuzzyDate, Partnership, Person } from './types.ts';

export type IssueCode =
  | 'duplicate-id'
  | 'missing-person'
  | 'missing-name'
  | 'invalid-date'
  | 'future-date'
  | 'death-without-status'
  | 'death-before-birth'
  | 'unusual-lifespan'
  | 'self-parent'
  | 'duplicate-parent'
  | 'too-many-biological-parents'
  | 'own-ancestor'
  | 'born-before-parent'
  | 'unusual-parent-age'
  | 'born-after-parent-death'
  | 'self-partner'
  | 'partnership-ends-before-start'
  | 'partnership-before-birth'
  | 'partnership-after-death';

/** Errors are impossible and block an edit. Warnings are merely unusual. */
export interface Issue {
  severity: 'error' | 'warning';
  code: IssueCode;
  message: string;
  /** Ids of the people, links or partnerships involved. */
  subjectIds: string[];
}

const YOUNGEST_USUAL_PARENT = 12;
const OLDEST_USUAL_MOTHER = 60;
const OLDEST_USUAL_PARENT = 90;
const LONGEST_USUAL_LIFE = 120;

type Report = (
  severity: Issue['severity'],
  code: IssueCode,
  message: string,
  ...subjectIds: string[]
) => void;

function boundsOf(date: FuzzyDate | undefined): DateBounds | undefined {
  return date && dateBounds(date);
}

function dayNumber(day: Date): number {
  return day.getFullYear() * 10_000 + (day.getMonth() + 1) * 100 + day.getDate();
}

function checkIds(tree: FamilyTree, report: Report): void {
  const seen = new Set<string>();
  for (const { id } of [...tree.people, ...tree.parentLinks, ...tree.partnerships]) {
    if (seen.has(id)) report('error', 'duplicate-id', `The id "${id}" is used more than once.`, id);
    seen.add(id);
  }

  const people = new Set(tree.people.map((person) => person.id));
  const requirePeople = (subjectId: string, ids: string[]) => {
    for (const id of ids) {
      if (!people.has(id)) {
        report('error', 'missing-person', `"${subjectId}" refers to missing person "${id}".`, subjectId, id);
      }
    }
  };
  for (const link of tree.parentLinks) requirePeople(link.id, [link.parentId, link.childId]);
  for (const partnership of tree.partnerships) requirePeople(partnership.id, partnership.partnerIds);
  if (tree.startPersonId !== undefined) requirePeople('startPersonId', [tree.startPersonId]);
}

function checkDate(
  date: FuzzyDate | undefined,
  what: string,
  subjectId: string,
  today: DateBounds,
  report: Report,
): void {
  if (!date) return;
  const bounds = dateBounds(date);
  if (!bounds) report('error', 'invalid-date', `${what} is not a real date.`, subjectId);
  else if (definitelyBefore(today, bounds)) {
    report('error', 'future-date', `${what} is in the future.`, subjectId);
  }
}

function checkPerson(person: Person, today: DateBounds, report: Report): void {
  const name = person.displayName.trim();
  if (name === '') report('error', 'missing-name', 'A person needs a display name.', person.id);
  checkDate(person.birth?.date, `The birth date of ${name}`, person.id, today, report);
  checkDate(person.death?.date, `The death date of ${name}`, person.id, today, report);

  if (person.death && person.lifeStatus !== 'deceased') {
    report('error', 'death-without-status', `${name} has death details but is not marked as deceased.`, person.id);
  }

  const birth = boundsOf(person.birth?.date);
  const death = boundsOf(person.death?.date);
  if (birth && death && definitelyBefore(death, birth)) {
    report('error', 'death-before-birth', `${name} died before being born.`, person.id);
    return;
  }
  const lifeEnd = death ?? (person.lifeStatus === 'living' ? today : undefined);
  if (birth && lifeEnd && minYearsBetween(birth, lifeEnd) > LONGEST_USUAL_LIFE) {
    const problem = death ? 'lived' : 'is marked as living at';
    report('warning', 'unusual-lifespan', `${name} ${problem} more than ${LONGEST_USUAL_LIFE} years.`, person.id);
  }
}

function checkParentAges(parent: Person, child: Person, biological: boolean, linkId: string, report: Report): void {
  const childBirth = boundsOf(child.birth?.date);
  if (!childBirth) return;
  const parentBirth = boundsOf(parent.birth?.date);
  const names = `${child.displayName} and ${parent.displayName}`;

  if (parentBirth && definitelyBefore(childBirth, parentBirth)) {
    // An adopted adult can be older than the adoptive parent, so only biology makes this impossible.
    report(
      biological ? 'error' : 'warning',
      'born-before-parent',
      `${child.displayName} was born before their parent ${parent.displayName}.`,
      linkId,
    );
    return;
  }
  if (!biological) return;

  if (parentBirth) {
    const oldest = parent.gender === 'female' ? OLDEST_USUAL_MOTHER : OLDEST_USUAL_PARENT;
    if (
      maxYearsBetween(parentBirth, childBirth) < YOUNGEST_USUAL_PARENT ||
      minYearsBetween(parentBirth, childBirth) > oldest
    ) {
      report('warning', 'unusual-parent-age', `The ages of ${names} are unusual for a parent and child.`, linkId);
    }
  }

  // Birth can follow a parent's death by months, or by years with modern medicine.
  const parentDeath = boundsOf(parent.death?.date);
  if (parentDeath && definitelyBefore(parentDeath, childBirth)) {
    if (parent.gender === 'female' || minYearsBetween(parentDeath, childBirth) >= 1) {
      report(
        'warning',
        'born-after-parent-death',
        `${child.displayName} was born after their parent ${parent.displayName} died.`,
        linkId,
      );
    }
  }
}

function checkParentLinks(tree: FamilyTree, index: TreeIndex, report: Report): void {
  const pairs = new Set<string>();
  for (const link of tree.parentLinks) {
    const parent = index.people.get(link.parentId);
    const child = index.people.get(link.childId);
    if (!parent || !child) continue;
    if (parent === child) {
      report('error', 'self-parent', `${child.displayName} cannot be their own parent.`, link.id);
      continue;
    }
    const pair = JSON.stringify([link.parentId, link.childId]);
    if (pairs.has(pair)) {
      report('error', 'duplicate-parent', `${parent.displayName} is already a parent of ${child.displayName}.`, link.id);
      continue;
    }
    pairs.add(pair);
    if (isLineage(link.type)) checkParentAges(parent, child, link.type === 'biological', link.id, report);
  }

  for (const person of tree.people) {
    const biological = index.parentLinksOf(person.id).filter((link) => link.type === 'biological');
    if (biological.length > 2) {
      report(
        'error',
        'too-many-biological-parents',
        `${person.displayName} has more than two biological parents.`,
        person.id,
      );
    }
  }
}

/**
 * Finds people who are their own ancestor.
 * Repeatedly removes anyone with no remaining parents; whoever is left is in or below a loop.
 * Doing the same from the other end leaves only the loops and the people between them.
 */
function checkAncestorLoops(tree: FamilyTree, index: TreeIndex, report: Report): void {
  const remaining = new Set(tree.people.map((person) => person.id));
  const isStuck = (relatives: string[]) => relatives.some((id) => remaining.has(id));
  const parents = (id: string) =>
    index.parentLinksOf(id).filter((l) => isLineage(l.type) && l.parentId !== id).map((l) => l.parentId);
  const children = (id: string) =>
    index.childLinksOf(id).filter((l) => isLineage(l.type) && l.childId !== id).map((l) => l.childId);

  for (const [needed, affected] of [[parents, children], [children, parents]] as const) {
    const queue = [...remaining];
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (!remaining.has(id) || isStuck(needed(id))) continue;
      remaining.delete(id);
      queue.push(...affected(id));
    }
  }
  if (remaining.size > 0) {
    const names = [...remaining].map((id) => index.people.get(id)?.displayName ?? id).join(', ');
    report('error', 'own-ancestor', `These people form a loop of ancestors: ${names}.`, ...remaining);
  }
}

function checkPartnership(
  partnership: Partnership,
  index: TreeIndex,
  today: DateBounds,
  report: Report,
): void {
  const { id, partnerIds, start, end } = partnership;
  if (partnerIds[0] === partnerIds[1]) {
    report('error', 'self-partner', 'A person cannot be their own partner.', id);
    return;
  }
  checkDate(start?.date, 'The start of the partnership', id, today, report);
  checkDate(end?.date, 'The end of the partnership', id, today, report);

  const startBounds = boundsOf(start?.date);
  const endBounds = boundsOf(end?.date);
  if (startBounds && endBounds && definitelyBefore(endBounds, startBounds)) {
    report('error', 'partnership-ends-before-start', 'The partnership ends before it starts.', id);
  }
  if (!startBounds) return;
  for (const partnerId of partnerIds) {
    const partner = index.people.get(partnerId);
    const birth = boundsOf(partner?.birth?.date);
    const death = boundsOf(partner?.death?.date);
    if (partner && birth && definitelyBefore(startBounds, birth)) {
      report('error', 'partnership-before-birth', `The partnership starts before ${partner.displayName} was born.`, id);
    }
    // Some countries allow posthumous marriage, so this is not blocked.
    if (partner && death && definitelyBefore(death, startBounds)) {
      report('warning', 'partnership-after-death', `The partnership starts after ${partner.displayName} died.`, id);
    }
  }
}

export function validateTree(tree: FamilyTree, now: Date = new Date()): Issue[] {
  const issues: Issue[] = [];
  const report: Report = (severity, code, message, ...subjectIds) => {
    issues.push({ severity, code, message, subjectIds });
  };
  const today = { earliest: dayNumber(now), latest: dayNumber(now) };
  const index = indexTree(tree);

  checkIds(tree, report);
  for (const person of tree.people) checkPerson(person, today, report);
  checkParentLinks(tree, index, report);
  checkAncestorLoops(tree, index, report);
  for (const partnership of tree.partnerships) checkPartnership(partnership, index, today, report);
  return issues;
}

/**
 * Errors that an edit would introduce.
 * Existing errors are ignored, so a tree with one fault can still be repaired step by step.
 */
export function newErrors(before: FamilyTree, after: FamilyTree, now: Date = new Date()): Issue[] {
  const key = (issue: Issue) => JSON.stringify([issue.code, [...issue.subjectIds].sort()]);
  const known = new Set(validateTree(before, now).map(key));
  return validateTree(after, now).filter((issue) => issue.severity === 'error' && !known.has(key(issue)));
}
