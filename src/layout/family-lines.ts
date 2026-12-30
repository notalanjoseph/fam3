import type { ParentType } from '../model/types.ts';

/** The space a theme's cards and lines need. */
export interface CardSize {
  width: number;
  height: number;
  /** Distance from the top of a card to the line joining a couple. */
  joinY: number;
  /** Distance from a card to the nearest horizontal line above or below it. */
  firstLane: number;
  /** Distance between horizontal lines of different families. */
  laneHeight: number;
}

export const WIDE_CARDS: CardSize = { width: 156, height: 78, joinY: 39, firstLane: 28, laneHeight: 9 };
export const PORTRAIT_CARDS: CardSize = { width: 148, height: 186, joinY: 58, firstLane: 36, laneHeight: 14 };

/** Space between a card and a line that passes beside it. */
const BESIDE = 10;

export type LineStyle = ParentType | 'partner' | 'former';

export interface Line {
  key: string;
  style: LineStyle;
  points: [x: number, y: number][];
  /** For couples in one row, where the line to their children starts. */
  joinX?: number;
}

/** Where a card stands. The key differs when one person appears several times. */
export interface Spot {
  key: string;
  /** Horizontal centre of the card. */
  x: number;
  row: number;
}

export interface ParentLine {
  parent: Spot;
  child: Spot;
  type: ParentType;
}

/** Children with the same parents and the same kind of link, whose lines share one horizontal part. */
export interface FamilyGroup {
  parents: Spot[];
  children: Spot[];
  type: ParentType;
  /** For couples, the point on the line between them where the children's line starts. */
  joinX?: number;
  lane: number;
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** The middle of the couple's line, or a gap beside one of them when other cards are in between. */
function findJoin(
  left: Spot,
  right: Spot,
  spots: readonly Spot[],
  partnerCount: (key: string) => number,
  { width }: CardSize,
): number {
  const middle = (left.x + right.x) / 2;
  const isCovered = spots.some((spot) => spot.row === left.row && Math.abs(spot.x - middle) < width / 2);
  if (!isCovered) return middle;
  // The person with fewer partners has a gap that belongs to this couple alone.
  const offset = width / 2 + BESIDE;
  return partnerCount(left.key) < partnerCount(right.key) ? left.x + offset : right.x - offset;
}

function listPartners(partners: readonly (readonly [string, string])[]): Map<string, string[]> {
  const partnersOf = new Map<string, string[]>();
  for (const [first, second] of partners) {
    append(partnersOf, first, second);
    append(partnersOf, second, first);
  }
  return partnersOf;
}

/** Draws the lines that join couples. */
export function drawCouples(
  couples: readonly { key: string; pair: readonly [Spot, Spot]; isFormer: boolean }[],
  spots: readonly Spot[],
  topOf: (row: number) => number,
  size: CardSize,
): Line[] {
  const partnersOf = listPartners(couples.map(({ pair: [first, second] }) => [first.key, second.key]));
  return couples.map(({ key, pair, isFormer }) => {
    const [left, right] = [...pair].sort((a, b) => a.x - b.x) as [Spot, Spot];
    return {
      key,
      style: isFormer ? 'former' : 'partner',
      points: pair.map((spot) => [spot.x, topOf(spot.row) + size.joinY]),
      ...(left.row === right.row && {
        joinX: findJoin(left, right, spots, (spot) => partnersOf.get(spot)?.length ?? 0, size),
      }),
    };
  });
}

/**
 * Groups parent links into families, and gives overlapping families different heights.
 * `partners` lists couples as pairs of spot keys.
 */
export function groupFamilies(
  links: readonly ParentLine[],
  spots: readonly Spot[],
  partners: readonly (readonly [string, string])[],
  size: CardSize,
): FamilyGroup[] {
  const partnersOf = listPartners(partners);

  const perChild = new Map<string, ParentLine[]>();
  for (const link of links) append(perChild, `${link.type}:${link.child.key}`, link);
  const groups = new Map<string, FamilyGroup>();
  for (const family of perChild.values()) {
    const { child, type } = family[0]!;
    const parents = family.map((link) => link.parent).sort((a, b) => a.x - b.x);
    const [left, right] = parents;
    const isPair = parents.length === 2 && left!.row === right!.row;
    for (const members of isPair ? [parents] : parents.map((parent) => [parent])) {
      const key = JSON.stringify([type, ...members.map((member) => member.key)]);
      const group = groups.get(key);
      if (group) {
        group.children.push(child);
        continue;
      }
      const isCouple = isPair && partnersOf.get(left!.key)?.includes(right!.key);
      groups.set(key, {
        parents: members,
        children: [child],
        type,
        lane: 0,
        ...(isCouple && { joinX: findJoin(left!, right!, spots, (spot) => partnersOf.get(spot)?.length ?? 0, size) }),
      });
    }
  }

  const extent = ({ parents, children, joinX }: FamilyGroup) => {
    const starts = joinX === undefined ? parents.map((parent) => parent.x) : [joinX];
    const xs = [...starts, ...children.map((child) => child.x)];
    return [Math.min(...xs), Math.max(...xs)] as const;
  };
  const laneEnds = new Map<number, number[]>();
  const ordered = [...groups.values()].sort((a, b) => extent(a)[0] - extent(b)[0]);
  for (const group of ordered) {
    const [left, right] = extent(group);
    const { row } = group.parents[0]!;
    const ends = laneEnds.get(row) ?? [];
    laneEnds.set(row, ends);
    const free = ends.findIndex((end) => end + BESIDE < left);
    group.lane = free === -1 ? ends.length : free;
    ends[group.lane] = right;
  }
  return ordered;
}

/** The space needed between a row and the next one, so that all its lines fit. */
export function gapBelow(row: number, groups: readonly FamilyGroup[], { firstLane, laneHeight }: CardSize): number {
  const lanes = groups.filter(({ parents }) => parents[0]!.row === row).map(({ lane }) => lane);
  return firstLane * 2 + Math.max(0, ...lanes) * laneHeight;
}

export function drawFamilies(groups: readonly FamilyGroup[], topOf: (row: number) => number, size: CardSize): Line[] {
  return groups.flatMap(({ parents, children, type, joinX, lane }) => {
    const top = topOf(parents[0]!.row);
    const bottom = top + size.height;
    const middle = bottom + size.firstLane + lane * size.laneHeight;
    const starts =
      joinX === undefined
        ? parents.map((parent) => ({ key: parent.key, x: parent.x, y: bottom }))
        : [{ key: parents.map((parent) => parent.key).join('&'), x: joinX, y: top + size.joinY }];
    return starts.flatMap((start) =>
      children.map((child): Line => ({
        key: `${start.key}>${child.key}:${type}`,
        style: type,
        points: [[start.x, start.y], [start.x, middle], [child.x, middle], [child.x, topOf(child.row)]],
      })),
    );
  });
}
