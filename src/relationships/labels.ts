import { isFormer, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import type { Gender, Partnership } from '../model/types.ts';
import type { Path, Step } from './path.ts';
import { peopleOn } from './path.ts';

type Terms = readonly [female: string, male: string, neutral: string];

const PARENT: Terms = ['mother', 'father', 'parent'];
const CHILD: Terms = ['daughter', 'son', 'child'];
const SIBLING: Terms = ['sister', 'brother', 'sibling'];
const AUNT: Terms = ['aunt', 'uncle', 'aunt or uncle'];
const NIECE: Terms = ['niece', 'nephew', 'niece or nephew'];
const SPOUSE: Terms = ['wife', 'husband', 'spouse'];

function pick(terms: Terms, gender: Gender | undefined): string {
  if (gender === 'female') return terms[0];
  if (gender === 'male') return terms[1];
  return terms[2];
}

function genderOf(index: TreeIndex, personId: string): Gender | undefined {
  return index.people.get(personId)?.gender;
}

/** One or two "greats" are spelt out. More are counted, as in "3× great-grandmother". */
function withGreats(count: number, term: string): string {
  if (count <= 0) return term;
  if (count <= 2) return 'great-'.repeat(count) + term;
  return `${count}× great-${term}`;
}

function ordinal(value: number): string {
  const words = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  const word = words[value];
  if (word) return word;
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`;
  return `${value}${['th', 'st', 'nd', 'rd'][value % 10] ?? 'th'}`;
}

function removal(count: number): string {
  if (count === 0) return '';
  if (count === 1) return ' once removed';
  if (count === 2) return ' twice removed';
  return ` ${count} times removed`;
}

export interface KinShape {
  /** Generations from the first person up to the shared ancestor. */
  up: number;
  /** Generations from the shared ancestor down to the second person. */
  down: number;
}

/** The plain term for a relative by descent, ignoring adoption and half relationships. */
export function kinTerm({ up, down }: KinShape, gender: Gender | undefined): string {
  if (down === 0) {
    return up === 1 ? pick(PARENT, gender) : withGreats(up - 2, `grand${pick(PARENT, gender)}`);
  }
  if (up === 0) {
    return down === 1 ? pick(CHILD, gender) : withGreats(down - 2, `grand${pick(CHILD, gender)}`);
  }
  if (up === 1 && down === 1) return pick(SIBLING, gender);
  if (down === 1) return withGreats(up - 2, pick(AUNT, gender));
  if (up === 1) return withGreats(down - 2, pick(NIECE, gender));
  return `${ordinal(Math.min(up, down) - 1)} cousin${removal(Math.abs(up - down))}`;
}

export function kinShape(path: Path): KinShape {
  const up = path.steps.filter((step) => step.link === 'parent').length;
  return { up, down: path.steps.length - up };
}

/**
 * True when the two siblings joining the branches are known to share only one biological parent.
 * If either has a parent missing, it cannot be known, so the plain term is used.
 */
function isHalf(index: TreeIndex, path: Path, { up, down }: KinShape): boolean {
  if (up === 0 || down === 0) return false;
  const people = peopleOn(path);
  const birthParents = (id: string) =>
    index
      .parentLinksOf(id)
      .filter((link) => link.type === 'biological' || link.type === 'unknown')
      .map((link) => link.parentId);
  const first = birthParents(people[up - 1]!);
  const second = birthParents(people[up + 1]!);
  return first.length === 2 && second.length === 2 && first.filter((id) => second.includes(id)).length === 1;
}

/** The full label for a path made only of parent steps followed by child steps. */
export function kinLabel(index: TreeIndex, path: Path): string {
  const shape = kinShape(path);
  const term = kinTerm(shape, genderOf(index, peopleOn(path).at(-1)!));
  if (path.steps.some((step) => step.adoptive)) {
    return shape.up <= 1 && shape.down <= 1 ? `adoptive ${term}` : `${term} by adoption`;
  }
  return isHalf(index, path, shape) ? `half-${term}` : term;
}

/** The partnership that best describes a couple: a current one if there is any. */
export function partnershipBetween(index: TreeIndex, a: string, b: string): Partnership | undefined {
  const shared = index.partnershipsOf(a).filter((partnership) => otherPartner(partnership, a) === b);
  return shared.find((partnership) => !isFormer(partnership)) ?? shared[0];
}

export function partnerLabel(index: TreeIndex, fromId: string, toId: string): string {
  const partnership = partnershipBetween(index, fromId, toId);
  const former = partnership && isFormer(partnership) ? 'former ' : '';
  if (partnership?.type === 'marriage') return former + pick(SPOUSE, genderOf(index, toId));
  return `${former}${partnership?.type === 'civil-union' ? 'civil partner' : 'partner'}`;
}

/** "Stepmother", "step-grandson" or "stepbrother", from the matching relationship by descent. */
export function stepLabel(index: TreeIndex, shape: KinShape, toId: string): string {
  const term = kinTerm(shape, genderOf(index, toId));
  return shape.up <= 1 && shape.down <= 1 ? `step${term}` : `step-${term}`;
}

function singleStepLabel(index: TreeIndex, fromId: string, step: Step): string {
  switch (step.link) {
    case 'partner':
      return partnerLabel(index, fromId, step.personId);
    case 'step-parent':
      return stepLabel(index, { up: 1, down: 0 }, step.personId);
    case 'step-child':
      return stepLabel(index, { up: 0, down: 1 }, step.personId);
    default:
      return step.link;
  }
}

/** Describes any path in plain words, such as "first cousin's wife's brother". */
export function describePath(index: TreeIndex, path: Path): string {
  const labels: string[] = [];
  let position = 0;
  let currentId = path.startId;
  while (position < path.steps.length) {
    const segment: Step[] = [];
    for (let step = path.steps[position]; step; step = path.steps[position + segment.length]) {
      const goesBackUp = step.link === 'parent' && segment.at(-1)?.link === 'child';
      if ((step.link !== 'parent' && step.link !== 'child') || goesBackUp) break;
      segment.push(step);
    }
    if (segment.length > 0) {
      labels.push(kinLabel(index, { startId: currentId, steps: segment }));
    } else {
      const step = path.steps[position]!;
      labels.push(singleStepLabel(index, currentId, step));
      segment.push(step);
    }
    position += segment.length;
    currentId = segment.at(-1)!.personId;
  }
  return labels.join("'s ");
}
