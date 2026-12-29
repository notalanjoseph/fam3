import { compareByBirth } from '../model/display.ts';
import { isFormer, isLineage, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import type { ParentLink, ParentType } from '../model/types.ts';
import { CARD_HEIGHT, CARD_WIDTH } from './focus-layout.ts';
import type { Line } from './focus-layout.ts';

const GAP = 24;
const SLOT = CARD_WIDTH + GAP;
const PADDING = 32;
const FAMILY_GAP = SLOT;
const LANE_HEIGHT = 10;
const ORDER_SWEEPS = 16;
const SETTLE_SWEEPS = 12;
const ALIGN_PASSES = 50;

export interface FullCard {
  personId: string;
  /** Top left corner. */
  x: number;
  y: number;
  hasChildren: boolean;
  isCollapsed: boolean;
  /** How many descendants are hidden below a collapsed person. */
  hiddenCount: number;
}

export interface FullLayout {
  cards: FullCard[];
  lines: Line[];
  width: number;
  height: number;
}

/** Partners and co-parents drawn side by side. */
interface Block {
  members: string[];
  left: number;
}

function average(values: number[]): number | undefined {
  return values.length === 0 ? undefined : values.reduce((total, value) => total + value, 0) / values.length;
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Family connections among the people being shown. */
class Kin {
  readonly #index: TreeIndex;
  readonly #shown: ReadonlySet<string>;

  constructor(index: TreeIndex, shown: ReadonlySet<string>) {
    this.#index = index;
    this.#shown = shown;
  }

  #links(links: readonly ParentLink[], lineage: boolean): ParentLink[] {
    return links.filter(
      (link) =>
        isLineage(link.type) === lineage &&
        link.parentId !== link.childId &&
        this.#shown.has(link.parentId) &&
        this.#shown.has(link.childId),
    );
  }

  parents(id: string, lineage = true): string[] {
    return this.#links(this.#index.parentLinksOf(id), lineage).map((link) => link.parentId);
  }

  children(id: string, lineage = true): string[] {
    return this.#links(this.#index.childLinksOf(id), lineage).map((link) => link.childId);
  }

  /** Partners, and people who share a child. */
  mates(id: string): string[] {
    const partners = this.#index.partnershipsOf(id).map((partnership) => otherPartner(partnership, id));
    const coParents = this.children(id).flatMap((childId) => this.parents(childId));
    return [...new Set([...partners, ...coParents])].filter((mate) => mate !== id && this.#shown.has(mate));
  }
}

/** Everyone reachable from a person, following the connections given by `next`. */
function reach(startId: string, next: (id: string) => string[]): Set<string> {
  const found = new Set([startId]);
  for (const id of found) for (const other of next(id)) found.add(other);
  return found;
}

/**
 * Decides who is shown. Collapsing a person hides their descendants, and also anyone who is
 * connected to the rest of the tree only through those descendants, such as a child's in-laws.
 */
function choosePeople(index: TreeIndex, collapsed: ReadonlySet<string>) {
  const everyone = new Set(index.people.keys());
  const all = new Kin(index, everyone);
  const hiddenCounts = new Map<string, number>();
  const hidden = new Set<string>();
  for (const id of collapsed) {
    if (!everyone.has(id)) continue;
    const descendants = reach(id, (at) => all.children(at));
    descendants.delete(id);
    hiddenCounts.set(id, descendants.size);
    for (const descendant of descendants) hidden.add(descendant);
  }
  if (hidden.size === 0) return { shown: everyone, hiddenCounts };

  const remaining = new Set([...everyone].filter((id) => !hidden.has(id)));
  const rest = new Kin(index, remaining);
  const around = (kin: Kin) => (id: string) => [
    ...kin.parents(id), ...kin.children(id), ...kin.mates(id), ...kin.parents(id, false), ...kin.children(id, false),
  ];
  const shown = new Set(remaining);
  const checked = new Set<string>();
  for (const id of remaining) {
    if (checked.has(id)) continue;
    const group = reach(id, around(rest));
    for (const member of group) checked.add(member);
    const wasCutOff = [...group].some((member) => around(all)(member).some((other) => hidden.has(other)));
    if (wasCutOff && ![...group].some((member) => collapsed.has(member))) {
      for (const member of group) shown.delete(member);
    }
  }
  return { shown, hiddenCounts };
}

/** Splits people into separate families, giving each person a generation within their family. */
function assignGenerations(kin: Kin, order: string[]): Map<string, number>[] {
  const families: Map<string, number>[] = [];
  const placed = new Set<string>();
  for (const startId of order) {
    if (placed.has(startId)) continue;
    const generations = new Map([[startId, 0]]);
    const queue = [startId];
    const place = (ids: string[], generation: number) => {
      for (const id of ids) {
        if (generations.has(id)) continue;
        generations.set(id, generation);
        queue.push(id);
      }
    };
    let weakFrom = 0;
    for (let at = 0; at < queue.length; at += 1) {
      const id = queue[at]!;
      const generation = generations.get(id)!;
      place(kin.mates(id), generation);
      place(kin.parents(id), generation - 1);
      place(kin.children(id), generation + 1);
      // Step-parents and guardians only decide a position when nothing else connects someone.
      while (at === queue.length - 1 && weakFrom < queue.length) {
        const weak = queue[weakFrom]!;
        weakFrom += 1;
        place(kin.parents(weak, false), generations.get(weak)! - 1);
        place(kin.children(weak, false), generations.get(weak)! + 1);
      }
    }

    // Marriages between generations can leave a child level with a parent, so move the child down.
    const settle = (withMates: boolean, passes: number) => {
      for (let pass = 0, moved = true; moved && pass < passes; pass += 1) {
        moved = false;
        for (const id of queue) {
          const lowest = Math.max(
            generations.get(id)!,
            ...kin.parents(id).map((parent) => generations.get(parent)! + 1),
            ...(withMates ? kin.mates(id).map((mate) => generations.get(mate)!) : []),
          );
          if (lowest > generations.get(id)!) {
            generations.set(id, lowest);
            moved = true;
          }
        }
      }
    };
    settle(true, ALIGN_PASSES);
    settle(false, queue.length);

    const top = Math.min(...generations.values());
    for (const [id, generation] of generations) {
      generations.set(id, generation - top);
      placed.add(id);
    }
    families.push(generations);
  }
  return families;
}

/** Orders a group so that partners are next to each other wherever possible. */
function arrangeMates(ids: string[], kin: Kin): string[] {
  const inside = new Set(ids);
  const matesOf = (id: string) => kin.mates(id).filter((mate) => inside.has(mate));
  const result: string[] = [];
  const visit = (id: string) => {
    if (result.includes(id)) return;
    result.push(id);
    for (const mate of matesOf(id)) visit(mate);
  };
  for (const id of [...ids].sort((a, b) => matesOf(a).length - matesOf(b).length)) visit(id);
  return result;
}

/** Puts blocks as close as possible to where they want to be, in order and without overlaps. */
function spread(row: Block[], wanted: (number | undefined)[]): void {
  const groups: { total: number; weight: number; blocks: Block[]; offsets: number[] }[] = [];
  let offset = 0;
  row.forEach((block, position) => {
    const weight = wanted[position] === undefined ? 0.01 : 1;
    let group = {
      total: ((wanted[position] ?? block.left) - offset) * weight,
      weight,
      blocks: [block],
      offsets: [offset],
    };
    for (let last = groups.at(-1); last && last.total / last.weight > group.total / group.weight; last = groups.at(-1)) {
      groups.pop();
      group = {
        total: last.total + group.total,
        weight: last.weight + group.weight,
        blocks: [...last.blocks, ...group.blocks],
        offsets: [...last.offsets, ...group.offsets],
      };
    }
    groups.push(group);
    offset += block.members.length * SLOT;
  });
  for (const { total, weight, blocks, offsets } of groups) {
    blocks.forEach((block, position) => {
      block.left = total / weight + offsets[position]!;
    });
  }
}

/** Finds a horizontal centre for everyone in one family. */
function placeFamily(index: TreeIndex, kin: Kin, generations: Map<string, number>) {
  const rows: Block[][] = [];
  const blockOf = new Map<string, Block>();
  const sortByBirth = (ids: string[]) =>
    [...ids].sort((a, b) => compareByBirth(index.people.get(a)!, index.people.get(b)!));

  // Start in family order, so that brothers and sisters begin next to each other, oldest first.
  const addBlock = (id: string) => {
    if (blockOf.has(id)) return;
    const row = generations.get(id)!;
    const group = reach(id, (at) => kin.mates(at).filter((mate) => generations.get(mate) === row && !blockOf.has(mate)));
    const block = { members: arrangeMates([...group], kin), left: 0 };
    (rows[row] ??= []).push(block);
    for (const member of block.members) blockOf.set(member, block);
    for (const child of sortByBirth(block.members.flatMap((member) => kin.children(member)))) addBlock(child);
  };
  for (const [id] of [...generations].sort((a, b) => a[1] - b[1])) addBlock(id);

  const centre = (id: string) => {
    const block = blockOf.get(id)!;
    return block.left + (block.members.indexOf(id) + 0.5) * SLOT;
  };
  const underParents = (block: Block) =>
    average(
      block.members.flatMap((member, position) => {
        const middle = average(kin.parents(member).map(centre));
        return middle === undefined ? [] : [middle - (position + 0.5) * SLOT];
      }),
    );
  const overChildren = (block: Block) =>
    average(
      [...new Set(block.members.flatMap((member) => kin.children(member)))].map((child) => {
        const parents = kin.parents(child).filter((parent) => blockOf.get(parent) === block);
        return centre(child) - average(parents.map((parent) => (block.members.indexOf(parent) + 0.5) * SLOT))!;
      }),
    );

  const reorder = (row: Block[], want: (block: Block) => number | undefined) => {
    for (const block of row) {
      const [first, second] = block.members.map((member) => average(kin.parents(member).map(centre)));
      if (block.members.length === 2 && first !== undefined && second !== undefined && first > second) {
        block.members.reverse();
      }
    }
    const middles = new Map(
      row.map((block) => [block, (want(block) ?? block.left) + (block.members.length * SLOT) / 2]),
    );
    row.sort((a, b) => middles.get(a)! - middles.get(b)!);
    spread(row, row.map(want));
  };
  const lineLength = () => {
    let total = 0;
    for (const id of generations.keys()) {
      for (const parent of kin.parents(id)) total += Math.abs(centre(id) - centre(parent));
    }
    return total;
  };

  for (const row of rows) spread(row, row.map(() => 0));
  let best = { length: Infinity, rows: rows.map((row) => row.map((block) => ({ block, ...block }))) };
  for (let sweep = 0; sweep < ORDER_SWEEPS; sweep += 1) {
    if (sweep % 2 === 0) for (const row of rows) reorder(row, underParents);
    else for (const row of rows.toReversed()) reorder(row, overChildren);
    const length = lineLength();
    if (length < best.length) {
      best = {
        length,
        rows: rows.map((row) => row.map((block) => ({ block, left: block.left, members: [...block.members] }))),
      };
    }
  }
  // Keep the tidiest order found, then settle the positions without changing it.
  best.rows.forEach((row, position) => {
    rows[position] = row.map(({ block, left, members }) => Object.assign(block, { left, members }));
  });
  for (let sweep = 0; sweep < SETTLE_SWEEPS; sweep += 1) {
    for (const row of sweep % 2 === 0 ? rows : rows.toReversed()) {
      spread(row, row.map((block) => average([underParents(block), overChildren(block)].filter((x) => x !== undefined))));
    }
  }
  return new Map([...generations.keys()].map((id) => [id, centre(id)]));
}

/** Children that hang from the same parents by the same kind of link, drawn as one set of lines. */
interface Brood {
  sourceIds: string[];
  type: ParentType;
  childIds: string[];
  /** Where the line leaves the parents. */
  x: number;
  row: number;
  lane: number;
}

function findBroods(index: TreeIndex, centres: Map<string, number>, rows: Map<string, number>): Brood[] {
  const broods = new Map<string, Brood>();
  const add = (sourceIds: string[], type: ParentType, childId: string) => {
    const key = JSON.stringify([sourceIds, type]);
    const brood = broods.get(key);
    if (brood) {
      brood.childIds.push(childId);
      return;
    }
    const x = average(sourceIds.map((id) => centres.get(id)!))!;
    broods.set(key, { sourceIds, type, childIds: [childId], x, row: rows.get(sourceIds[0]!)!, lane: 0 });
  };

  for (const childId of centres.keys()) {
    const byType = new Map<ParentType, string[]>();
    for (const { parentId, type } of index.parentLinksOf(childId)) {
      if (parentId !== childId && centres.has(parentId)) append(byType, type, parentId);
    }
    for (const [type, parentIds] of byType) {
      const [first, second] = parentIds.sort((a, b) => centres.get(a)! - centres.get(b)!);
      const sideBySide =
        parentIds.length === 2 &&
        rows.get(first!) === rows.get(second!) &&
        centres.get(second!)! - centres.get(first!)! < SLOT * 1.5;
      if (sideBySide) add(parentIds, type, childId);
      else for (const parentId of parentIds) add([parentId], type, childId);
    }
  }
  return [...broods.values()];
}

/** Gives overlapping horizontal lines their own height. Returns the lanes used below each row. */
function assignLanes(broods: Brood[], centres: Map<string, number>): Map<number, number> {
  const extent = (brood: Brood) => {
    const xs = [brood.x, ...brood.childIds.map((id) => centres.get(id)!)];
    return [Math.min(...xs), Math.max(...xs)] as const;
  };
  const counts = new Map<number, number>();
  const laneEnds = new Map<number, number[]>();
  for (const brood of broods.sort((a, b) => extent(a)[0] - extent(b)[0])) {
    const [left, right] = extent(brood);
    const ends = laneEnds.get(brood.row) ?? [];
    laneEnds.set(brood.row, ends);
    const free = ends.findIndex((end) => end + GAP / 2 < left);
    brood.lane = free === -1 ? ends.length : free;
    ends[brood.lane] = right;
    counts.set(brood.row, ends.length);
  }
  return counts;
}

/** Lays out everyone once, one generation per row. Separate families are placed side by side. */
export function layoutFull(
  index: TreeIndex,
  startId: string | undefined,
  collapsed: ReadonlySet<string> = new Set(),
): FullLayout {
  const { shown, hiddenCounts } = choosePeople(index, collapsed);
  if (shown.size === 0) return { cards: [], lines: [], width: 0, height: 0 };
  const kin = new Kin(index, shown);
  const order = startId !== undefined && shown.has(startId) ? [startId, ...shown] : [...shown];

  const centres = new Map<string, number>();
  const rows = new Map<string, number>();
  let right = PADDING;
  for (const generations of assignGenerations(kin, order)) {
    const family = placeFamily(index, kin, generations);
    const shift = right + CARD_WIDTH / 2 - Math.min(...family.values());
    for (const [id, x] of family) {
      centres.set(id, x + shift);
      rows.set(id, generations.get(id)!);
    }
    right = Math.max(...family.values()) + shift + CARD_WIDTH / 2 + FAMILY_GAP;
  }

  const broods = findBroods(index, centres, rows);
  const lanes = assignLanes(broods, centres);
  const tops = [PADDING];
  const lastRow = Math.max(...rows.values());
  for (let row = 0; row < lastRow; row += 1) {
    tops.push(tops[row]! + CARD_HEIGHT + 60 + (lanes.get(row) ?? 1) * LANE_HEIGHT);
  }
  const topOf = (id: string) => tops[rows.get(id)!]!;

  const lines: Line[] = [];
  const drawn = new Set<string>();
  for (const id of shown) {
    for (const partnership of index.partnershipsOf(id)) {
      const mateId = otherPartner(partnership, id);
      const key = [id, mateId].sort().join('+');
      if (!shown.has(mateId) || drawn.has(key)) continue;
      drawn.add(key);
      const shared = index.partnershipsOf(id).filter((other) => otherPartner(other, id) === mateId);
      lines.push({
        key,
        style: shared.every(isFormer) ? 'former' : 'partner',
        points: [id, mateId].map((end) => [centres.get(end)!, topOf(end) + CARD_HEIGHT / 2]),
      });
    }
  }
  for (const { sourceIds, type, childIds, x, row, lane } of broods) {
    const bottom = tops[row]! + CARD_HEIGHT;
    const start = sourceIds.length === 2 ? bottom - CARD_HEIGHT / 2 : bottom;
    const middle = bottom + 32 + lane * LANE_HEIGHT;
    for (const childId of childIds) {
      const childX = centres.get(childId)!;
      lines.push({
        key: `${sourceIds.join('&')}>${childId}:${type}`,
        style: type,
        points: [[x, start], [x, middle], [childX, middle], [childX, topOf(childId)]],
      });
    }
  }

  const all = new Kin(index, new Set(index.people.keys()));
  return {
    cards: [...shown].map((personId) => ({
      personId,
      x: centres.get(personId)! - CARD_WIDTH / 2,
      y: topOf(personId),
      hasChildren: all.children(personId).length > 0,
      isCollapsed: collapsed.has(personId),
      hiddenCount: hiddenCounts.get(personId) ?? 0,
    })),
    lines,
    width: right - FAMILY_GAP + PADDING,
    height: tops[lastRow]! + CARD_HEIGHT + PADDING,
  };
}
