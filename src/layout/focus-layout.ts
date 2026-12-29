import { compareByBirth } from '../model/display.ts';
import { isFormer, isLineage, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import { PARENT_TYPES } from '../model/types.ts';
import type { ParentLink, ParentType, Person } from '../model/types.ts';

export const CARD_WIDTH = 156;
export const CARD_HEIGHT = 78;
const SLOT = CARD_WIDTH + 20;
const ROW = CARD_HEIGHT + 78;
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

export type LineStyle = ParentType | 'partner' | 'former';

export interface Line {
  key: string;
  style: LineStyle;
  points: [x: number, y: number][];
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
  next: (personId: string) => { person: Person; link: ParentLink }[],
  trail: string[] = [],
): Branch {
  const branches =
    depth === 0 || trail.includes(person.id)
      ? []
      : next(person.id).map(({ person: relative, link }) => ({
          ...grow(index, relative, depth - 1, next, [...trail, person.id]),
          link,
        }));
  const width = branches.reduce((total, branch) => total + branch.width, 0);
  return { person, branches, width: Math.max(SLOT, width) };
}

/** Places one person among nearby generations. Siblings go to their left and partners to their right. */
export function layoutFocus(index: TreeIndex, focusId: string, up: number, down: number): FocusLayout {
  const focus = index.people.get(focusId);
  if (!focus) return { cards: [], lines: [], width: 0, height: 0 };
  const cards: Card[] = [];
  const lines: Line[] = [];
  const personOf = (id: string) => index.people.get(id)!;

  const addCard = (key: string, personId: string, centre: number, row: number): Card => {
    const card = {
      key,
      personId,
      x: centre - CARD_WIDTH / 2,
      y: row * ROW,
      isFocus: key === 'focus',
      repeated: false,
    };
    cards.push(card);
    return card;
  };
  /** `lane` separates the horizontal parts of lines that start from different parents. */
  const joinParent = (parent: Card, child: Card, style: ParentType, lane = 0) => {
    const from = parent.x + CARD_WIDTH / 2;
    const to = child.x + CARD_WIDTH / 2;
    const top = parent.y + CARD_HEIGHT;
    const middle = top + 24 + (lane % 5) * 8;
    lines.push({
      key: `${parent.key}>${child.key}`,
      style,
      points: [[from, top], [from, middle], [to, middle], [to, child.y]],
    });
  };
  const joinPartners = (first: Card, second: Card) => {
    const shared = index
      .partnershipsOf(first.personId)
      .filter((partnership) => otherPartner(partnership, first.personId) === second.personId);
    if (shared.length === 0) return;
    const middle = first.y + CARD_HEIGHT / 2;
    lines.push({
      key: `${first.key}+${second.key}`,
      style: shared.every(isFormer) ? 'former' : 'partner',
      points: [[first.x + CARD_WIDTH / 2, middle], [second.x + CARD_WIDTH / 2, middle]],
    });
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

  const place = (branch: Branch, card: Card, centre: number, row: number, step: 1 | -1): Card[] => {
    let left = centre - branch.branches.reduce((total, next) => total + next.width, 0) / 2;
    const placed = branch.branches.map((next, position) => {
      const nextCentre = left + next.width / 2;
      left += next.width;
      const nextCard = addCard(`${card.key}/${step}:${next.person.id}`, next.person.id, nextCentre, row + step);
      if (step === 1) joinParent(card, nextCard, next.link!.type);
      else joinParent(nextCard, card, next.link!.type, position);
      place(next, nextCard, nextCentre, row + step, step);
      return nextCard;
    });
    if (step === -1) {
      placed.forEach((first, position) => {
        for (const second of placed.slice(position + 1)) joinPartners(first, second);
      });
    }
    return placed;
  };

  const focusCard = addCard('focus', focusId, 0, 0);
  const parentCards = place(grow(index, focus, up, parentsOf), focusCard, 0, 0, -1);
  const childCards = place(grow(index, focus, down, childrenOf), focusCard, 0, 0, 1);

  // Sharing only a step-parent or guardian does not make someone a sibling here.
  const siblingIds = new Set(
    index
      .parentLinksOf(focusId)
      .filter((link) => isLineage(link.type))
      .flatMap((link) => index.childLinksOf(link.parentId))
      .filter((link) => isLineage(link.type) && link.childId !== focusId)
      .map((link) => link.childId),
  );
  const siblings = [...siblingIds].map(personOf).sort(compareByBirth).reverse();
  siblings.forEach((sibling, position) => {
    const card = addCard(`sibling:${sibling.id}`, sibling.id, -SLOT * (position + 1), 0);
    parentCards.forEach((parent, lane) => {
      const link = index.parentLinksOf(sibling.id).find(({ parentId }) => parentId === parent.personId);
      if (link) joinParent(parent, card, link.type, lane);
    });
  });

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
  [...partnerIds].forEach((partnerId, position) => {
    const card = addCard(`partner:${partnerId}`, partnerId, SLOT * (position + 1), 0);
    joinPartners(focusCard, card);
    for (const child of childCards) {
      const link = index.parentLinksOf(child.personId).find(({ parentId }) => parentId === partnerId);
      if (link) joinParent(card, child, link.type, position + 1);
    }
  });

  const left = Math.min(...cards.map((card) => card.x)) - PADDING;
  const top = Math.min(...cards.map((card) => card.y)) - PADDING;
  const counts = new Map<string, number>();
  for (const { personId } of cards) counts.set(personId, (counts.get(personId) ?? 0) + 1);
  const moved = cards.map((card) => ({
    ...card,
    x: card.x - left,
    y: card.y - top,
    repeated: counts.get(card.personId)! > 1,
  }));
  return {
    cards: moved,
    lines: lines.map((line) => ({
      ...line,
      points: line.points.map(([x, y]): [number, number] => [x - left, y - top]),
    })),
    width: Math.max(...moved.map((card) => card.x)) + CARD_WIDTH + PADDING,
    height: Math.max(...moved.map((card) => card.y)) + CARD_HEIGHT + PADDING,
  };
}
