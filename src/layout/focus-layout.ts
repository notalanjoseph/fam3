import { compareByBirth } from '../model/display.ts';
import { isFormer, isLineage, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import { drawCouples, drawFamilies, gapBelow, groupFamilies, WIDE_CARDS } from './family-lines.ts';
import type { CardSize, Line, ParentLine, Spot } from './family-lines.ts';
import { PARENT_TYPES } from '../model/types.ts';
import type { ParentLink, Person } from '../model/types.ts';

const GAP = 20;
const PADDING = 24;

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

/** Places one person among nearby generations. Siblings go to their left and partners to their right. */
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
      .sort(
        (a, b) =>
          PARENT_TYPES.indexOf(a.link.type) - PARENT_TYPES.indexOf(b.link.type) ||
          a.person.displayName.localeCompare(b.person.displayName),
      );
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
  const focusSpot = addSpot('focus', focusId, 0, 0);
  const parentSpots = place(grow(index, focus, up, slot, parentsOf), focusSpot, 0, -1);
  // With one partner, the children hang below the middle of the couple.
  const childSpots = place(grow(index, focus, down, slot, childrenOf), focusSpot, partnerIds.size === 1 ? slot / 2 : 0, 1);

  // Sharing only a step-parent or guardian does not make someone a sibling here.
  const siblingIds = new Set(
    index
      .parentLinksOf(focusId)
      .filter((link) => isLineage(link.type))
      .flatMap((link) => index.childLinksOf(link.parentId))
      .filter((link) => isLineage(link.type) && link.childId !== focusId)
      .map((link) => link.childId),
  );
  const joinTo = (parent: PlacedSpot, child: PlacedSpot) => {
    const link = index.parentLinksOf(child.personId).find(({ parentId }) => parentId === parent.personId);
    if (link) links.push({ parent, child, type: link.type });
  };
  const siblings = [...siblingIds].map(personOf).sort(compareByBirth).reverse();
  siblings.forEach((sibling, position) => {
    const spot = addSpot(`sibling:${sibling.id}`, sibling.id, -slot * (position + 1), 0);
    for (const parent of parentSpots) joinTo(parent, spot);
  });
  [...partnerIds].forEach((partnerId, position) => {
    const spot = addSpot(`partner:${partnerId}`, partnerId, slot * (position + 1), 0);
    joinPartners(focusSpot, spot);
    for (const child of childSpots) joinTo(spot, child);
  });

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
