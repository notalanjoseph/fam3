import { compareByBirth, compareNames } from '../model/display.ts';
import { isFormer, isLineage, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import { drawCouples, drawFamilies, gapBelow, groupFamilies, WIDE_CARDS } from './family-lines.ts';
import type { CardSize, Line, ParentLine, Spot } from './family-lines.ts';
import { PARENT_TYPES } from '../model/types.ts';
import type { ParentLink, Person } from '../model/types.ts';

const GAP = 20;
const PADDING = 24;
/** With many siblings, parents stay within this many places of the open person, to remain in view. */
const FURTHEST_PARENTS = 2;

export interface Card {
  key: string;
  personId: string;
  /** Top left corner. */
  x: number;
  y: number;
  isFocus: boolean;
  /** True when marriages between relatives place this person in several spots. */
  repeated: boolean;
}

export interface FocusLayout {
  cards: Card[];
  lines: Line[];
  width: number;
  height: number;
}

/** A person with the relatives fanned out above or below them. */
interface Branch {
  person: Person;
  link?: ParentLink;
  branches: Branch[];
  width: number;
}

function grow(
  index: TreeIndex,
  person: Person,
  depth: number,
  slot: number,
  next: (personId: string) => { person: Person; link: ParentLink }[],
  trail: string[] = [],
): Branch {
  const branches =
    depth === 0 || trail.includes(person.id)
      ? []
      : next(person.id).map(({ person: relative, link }) => ({
          ...grow(index, relative, depth - 1, slot, next, [...trail, person.id]),
          link,
        }));
  const width = branches.reduce((total, branch) => total + branch.width, 0);
  return { person, branches, width: Math.max(slot, width) };
}

/** The order of two parents of one child, from left to right. */
function compareParents(a: { person: Person; link: ParentLink }, b: { person: Person; link: ParentLink }): number {
  return PARENT_TYPES.indexOf(a.link.type) - PARENT_TYPES.indexOf(b.link.type) || compareNames(a.person, b.person);
}

/**
 * The order of two partners, from left to right. It matches how they stand as parents above
 * their children, so that opening either of them does not make them swap sides.
 */
function comparePartners(index: TreeIndex, first: Person, second: Person): number {
  const children = index.childLinksOf(first.id).map(({ childId }) => index.people.get(childId)!).sort(compareByBirth);
  for (const child of children) {
    const links = index.parentLinksOf(child.id);
    const [a, b] = [first, second].map((person) => links.find(({ parentId }) => parentId === person.id));
    if (a && b) return compareParents({ person: first, link: a }, { person: second, link: b });
  }
  return compareNames(first, second);
}

/** Places one person among nearby generations, with their partners beside them and siblings in order of birth. */
export function layoutFocus(index: TreeIndex, focusId: string, up: number, down: number, size: CardSize = WIDE_CARDS): FocusLayout {
  const slot = size.width + GAP;
  const focus = index.people.get(focusId);
  if (!focus) return { cards: [], lines: [], width: 0, height: 0 };
  const spots: (Spot & { personId: string })[] = [];
  const links: ParentLine[] = [];
  const couples: [Spot & { personId: string }, Spot & { personId: string }][] = [];
  const personOf = (id: string) => index.people.get(id)!;

  const addSpot = (key: string, personId: string, x: number, row: number) => {
    const spot = { key, personId, x, row };
    spots.push(spot);
    return spot;
  };
  const partnershipsBetween = (first: string, second: string) =>
    index.partnershipsOf(first).filter((partnership) => otherPartner(partnership, first) === second);
  const joinPartners = (first: (typeof spots)[number], second: (typeof spots)[number]) => {
    if (partnershipsBetween(first.personId, second.personId).length > 0) couples.push([first, second]);
  };

  const parentsOf = (id: string) =>
    index
      .parentLinksOf(id)
      .map((link) => ({ person: personOf(link.parentId), link }))
      .sort(compareParents);
  const childrenOf = (id: string) =>
    index
      .childLinksOf(id)
      .map((link) => ({ person: personOf(link.childId), link }))
      .sort((a, b) => compareByBirth(a.person, b.person));

  type PlacedSpot = (typeof spots)[number];
  const place = (branch: Branch, spot: PlacedSpot, centre: number, step: 1 | -1): PlacedSpot[] => {
    let left = centre - branch.branches.reduce((total, next) => total + next.width, 0) / 2;
    const placed = branch.branches.map((next) => {
      const x = left + next.width / 2;
      left += next.width;
      const relative = addSpot(`${spot.key}/${step}:${next.person.id}`, next.person.id, x, spot.row + step);
      const [parent, child] = step === 1 ? [spot, relative] : [relative, spot];
      links.push({ parent, child, type: next.link!.type });
      place(next, relative, x, step);
      return relative;
    });
    if (step === -1) {
      placed.forEach((first, position) => {
        for (const second of placed.slice(position + 1)) joinPartners(first, second);
      });
    }
    return placed;
  };

  // The other parents of the children are shown too, even if no partnership is recorded.
  const partnerIds = new Set([
    ...index.partnershipsOf(focusId).map((partnership) => otherPartner(partnership, focusId)),
    ...index
      .childLinksOf(focusId)
      .filter((link) => isLineage(link.type))
      .flatMap((link) => index.parentLinksOf(link.childId))
      .filter((link) => isLineage(link.type) && link.parentId !== focusId)
      .map((link) => link.parentId),
  ]);
  const partners = [...partnerIds].map(personOf);
  const leftPartners = partners.filter((partner) => comparePartners(index, partner, focus) < 0);
  const rightPartners = partners.filter((partner) => !leftPartners.includes(partner));
  const focusSpot = addSpot('focus', focusId, 0, 0);
  // Sharing only a step-parent or guardian does not make someone a sibling here.
  const siblingIds = new Set(
    index
      .parentLinksOf(focusId)
      .filter((link) => isLineage(link.type))
      .flatMap((link) => index.childLinksOf(link.parentId))
      .filter((link) => isLineage(link.type) && link.childId !== focusId)
      .map((link) => link.childId),
  );
  const siblings = [...siblingIds].map(personOf).sort(compareByBirth);
  const older = siblings.filter((sibling) => compareByBirth(sibling, focus) < 0);
  const younger = siblings.filter((sibling) => !older.includes(sibling));
  // Parents stand over the middle of their children, so they stay put when another sibling is opened.
  const leftmost = older.length === 0 ? 0 : -(leftPartners.length + older.length);
  const rightmost = younger.length === 0 ? 0 : rightPartners.length + younger.length;
  const overSiblings = Math.max(-FURTHEST_PARENTS, Math.min(FURTHEST_PARENTS, (leftmost + rightmost) / 2)) * slot;
  const parentSpots = place(grow(index, focus, up, slot, parentsOf), focusSpot, overSiblings, -1);
  // With one partner, the children hang below the middle of the couple.
  const middle = partners.length === 1 ? (rightPartners.length - leftPartners.length) * (slot / 2) : 0;
  const childSpots = place(grow(index, focus, down, slot, childrenOf), focusSpot, middle, 1);

  const joinTo = (parent: PlacedSpot, child: PlacedSpot) => {
    const link = index.parentLinksOf(child.personId).find(({ parentId }) => parentId === parent.personId);
    if (link) links.push({ parent, child, type: link.type });
  };
  const placeBeside = (relatives: Person[], side: 1 | -1, isPartner: boolean, skip: number) => {
    relatives.forEach((person, position) => {
      const key = `${isPartner ? 'partner' : 'sibling'}:${person.id}`;
      const spot = addSpot(key, person.id, side * slot * (skip + position + 1), 0);
      if (!isPartner) for (const parent of parentSpots) joinTo(parent, spot);
      else {
        joinPartners(focusSpot, spot);
        for (const child of childSpots) joinTo(spot, child);
      }
    });
  };
  // Partners stand next to the focus. Older siblings are to the left of them all, and younger ones to the right.
  placeBeside(leftPartners, -1, true, 0);
  placeBeside(rightPartners, 1, true, 0);
  placeBeside(older.toReversed(), -1, false, leftPartners.length);
  placeBeside(younger, 1, false, rightPartners.length);

  const left = Math.min(...spots.map((spot) => spot.x)) - size.width / 2 - PADDING;
  for (const spot of spots) spot.x -= left;
  const groups = groupFamilies(links, spots, couples.map(([first, second]) => [first.key, second.key]), size);
  const tops = new Map<number, number>();
  const rows = [...new Set(spots.map((spot) => spot.row))].sort((a, b) => a - b);
  let bottom = 0;
  for (const row of rows) {
    const top = tops.size === 0 ? PADDING : bottom + gapBelow(row - 1, groups, size);
    tops.set(row, top);
    bottom = top + size.height;
  }
  const topOf = (row: number) => tops.get(row)!;

  const counts = new Map<string, number>();
  for (const { personId } of spots) counts.set(personId, (counts.get(personId) ?? 0) + 1);
  return {
    cards: spots.map(({ key, personId, x, row }) => ({
      key,
      personId,
      x: x - size.width / 2,
      y: topOf(row),
      isFocus: key === 'focus',
      repeated: counts.get(personId)! > 1,
    })),
    lines: [
      ...drawCouples(
        couples.map(([first, second]) => ({
          key: `${first.key}+${second.key}`,
          pair: [first, second] as const,
          isFormer: partnershipsBetween(first.personId, second.personId).every(isFormer),
        })),
        spots,
        topOf,
        size,
      ),
      ...drawFamilies(groups, topOf, size),
    ],
    width: Math.max(...spots.map((spot) => spot.x)) + size.width / 2 + PADDING,
    height: bottom + PADDING,
  };
}
