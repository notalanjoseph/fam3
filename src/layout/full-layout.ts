import { compareByBirth } from '../model/display.ts';
import { isFormer, isLineage, otherPartner } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import type { ParentLink } from '../model/types.ts';
import { drawCouples, drawFamilies, gapBelow, groupFamilies, WIDE_CARDS } from './family-lines.ts';
import type { CardSize, Line, Spot } from './family-lines.ts';

const GAP = 24;
const PADDING = 32;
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
function spread(row: Block[], wanted: (number | undefined)[], slot: number): void {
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
    offset += block.members.length * slot;
  });
  for (const { total, weight, blocks, offsets } of groups) {
    blocks.forEach((block, position) => {
      block.left = total / weight + offsets[position]!;
    });
  }
}

/** Finds a horizontal centre for everyone in one family. */
function placeFamily(index: TreeIndex, kin: Kin, generations: Map<string, number>, slot: number) {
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
    return block.left + (block.members.indexOf(id) + 0.5) * slot;
  };
  const underParents = (block: Block) =>
    average(
      block.members.flatMap((member, position) => {
        const middle = average(kin.parents(member).map(centre));
        return middle === undefined ? [] : [middle - (position + 0.5) * slot];
      }),
    );
  const overChildren = (block: Block) =>
    average(
      [...new Set(block.members.flatMap((member) => kin.children(member)))].map((child) => {
        const parents = kin.parents(child).filter((parent) => blockOf.get(parent) === block);
        return centre(child) - average(parents.map((parent) => (block.members.indexOf(parent) + 0.5) * slot))!;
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
      row.map((block) => [block, (want(block) ?? block.left) + (block.members.length * slot) / 2]),
    );
    row.sort((a, b) => middles.get(a)! - middles.get(b)!);
    spread(row, row.map(want), slot);
  };
  const lineLength = () => {
    let total = 0;
    for (const id of generations.keys()) {
      for (const parent of kin.parents(id)) total += Math.abs(centre(id) - centre(parent));
    }
    return total;
  };

  for (const row of rows) spread(row, row.map(() => 0), slot);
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
      spread(row, row.map((block) => average([underParents(block), overChildren(block)].filter((x) => x !== undefined))), slot);
    }
  }
  return new Map([...generations.keys()].map((id) => [id, centre(id)]));
}

/** Lays out everyone once, one generation per row. Separate families are placed side by side. */
export function layoutFull(
  index: TreeIndex,
  startId: string | undefined,
  collapsed: ReadonlySet<string> = new Set(),
  size: CardSize = WIDE_CARDS,
): FullLayout {
  const slot = size.width + GAP;
  const { shown, hiddenCounts } = choosePeople(index, collapsed);
  if (shown.size === 0) return { cards: [], lines: [], width: 0, height: 0 };
  const kin = new Kin(index, shown);
  const order = startId !== undefined && shown.has(startId) ? [startId, ...shown] : [...shown];

  const spots = new Map<string, Spot>();
  let right = PADDING;
  for (const generations of assignGenerations(kin, order)) {
    const family = placeFamily(index, kin, generations, slot);
    const shift = right + size.width / 2 - Math.min(...family.values());
    for (const [id, x] of family) {
      spots.set(id, { key: id, x: x + shift, row: generations.get(id)! });
    }
    right = Math.max(...family.values()) + shift + size.width / 2 + slot;
  }

  const couples = new Map<string, [Spot, Spot]>();
  for (const spot of spots.values()) {
    for (const partnership of index.partnershipsOf(spot.key)) {
      const mate = spots.get(otherPartner(partnership, spot.key));
      if (mate) couples.set([spot.key, mate.key].sort().join('+'), [spot, mate]);
    }
  }
  const links = [...spots.values()].flatMap((child) =>
    index.parentLinksOf(child.key).flatMap(({ parentId, type }) => {
      const parent = spots.get(parentId);
      return parent && parent !== child ? [{ parent, child, type }] : [];
    }),
  );
  const groups = groupFamilies(
    links,
    [...spots.values()],
    [...couples.values()].map(([first, second]) => [first.key, second.key]),
    size,
  );

  const tops = [PADDING];
  const lastRow = Math.max(...[...spots.values()].map((spot) => spot.row));
  for (let row = 0; row < lastRow; row += 1) tops.push(tops[row]! + size.height + gapBelow(row, groups, size));
  const topOf = (row: number) => tops[row]!;
  const lines = [
    ...drawCouples(
      [...couples].map(([key, pair]) => ({
        key,
        pair,
        isFormer: index
          .partnershipsOf(pair[0].key)
          .filter((partnership) => otherPartner(partnership, pair[0].key) === pair[1].key)
          .every(isFormer),
      })),
      [...spots.values()],
      topOf,
      size,
    ),
    ...drawFamilies(groups, topOf, size),
  ];

  const all = new Kin(index, new Set(index.people.keys()));
  return {
    cards: [...shown].map((personId) => ({
      personId,
      x: spots.get(personId)!.x - size.width / 2,
      y: topOf(spots.get(personId)!.row),
      hasChildren: all.children(personId).length > 0,
      isCollapsed: collapsed.has(personId),
      hiddenCount: hiddenCounts.get(personId) ?? 0,
    })),
    lines,
    width: right - slot + PADDING,
    height: tops[lastRow]! + size.height + PADDING,
  };
}
