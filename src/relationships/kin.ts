import { isLineage } from '../model/tree-index.ts';
import type { TreeIndex } from '../model/tree-index.ts';
import type { ParentLink } from '../model/types.ts';
import type { Path, Step } from './path.ts';

/** Around a thousand years. It also stops the search if the data contains a loop. */
const MAX_GENERATIONS = 40;

/** A climb from one person towards an ancestor, newest step first. */
interface Climb {
  personId: string;
  adoptive: boolean;
  generations: number;
  previous?: Climb;
}

export function lineageParents(index: TreeIndex, personId: string): ParentLink[] {
  return index.parentLinksOf(personId).filter((link) => isLineage(link.type));
}

/** Maps a person and all their ancestors to a rank that is always higher than their parents' ranks. */
function rankAncestors(index: TreeIndex, personId: string, ranks: Map<string, number>): number {
  const known = ranks.get(personId);
  if (known !== undefined) return known;
  ranks.set(personId, 0);
  let rank = 0;
  for (const link of lineageParents(index, personId)) {
    rank = Math.max(rank, 1 + rankAncestors(index, link.parentId, ranks));
  }
  ranks.set(personId, rank);
  return rank;
}

function toPath(up: Climb, down: Climb): Path {
  const ascent: Step[] = [];
  let start = up;
  for (; start.previous; start = start.previous) {
    ascent.push({ link: 'parent', personId: start.personId, ...(start.adoptive && { adoptive: true }) });
  }
  const descent: Step[] = [];
  for (let climb = down; climb.previous; climb = climb.previous) {
    descent.push({
      link: 'child',
      personId: climb.previous.personId,
      ...(climb.adoptive && { adoptive: true }),
    });
  }
  return { startId: start.personId, steps: [...ascent.reverse(), ...descent] };
}

function usesAdoption(climb: Climb | undefined): boolean {
  for (let at = climb; at; at = at.previous) if (at.adoptive) return true;
  return false;
}

/**
 * Finds the ways two people are related by descent, through every common ancestor.
 *
 * Both people climb towards their ancestors, and the one lower in the tree always moves first.
 * The climbs therefore meet at the first person they share, so no path visits anyone twice.
 * Equivalent climbs are merged, which keeps marriages between relatives from multiplying the work.
 */
export function kinPaths(index: TreeIndex, fromId: string, toId: string): Path[] {
  if (fromId === toId) return [];
  const fromRanks = new Map<string, number>();
  const toRanks = new Map<string, number>();
  rankAncestors(index, fromId, fromRanks);
  rankAncestors(index, toId, toRanks);
  if (![...fromRanks.keys()].some((id) => toRanks.has(id))) return [];

  // Only climb towards ancestors that both people share.
  const useful = new Map<string, boolean>();
  const isUseful = (id: string): boolean => {
    const known = useful.get(id);
    if (known !== undefined) return known;
    useful.set(id, false);
    const result =
      (fromRanks.has(id) && toRanks.has(id)) ||
      lineageParents(index, id).some((link) => isUseful(link.parentId));
    useful.set(id, result);
    return result;
  };
  const rankOf = (id: string) => fromRanks.get(id) ?? toRanks.get(id) ?? 0;

  const paths: Path[] = [];
  const seen = new Set<string>();
  const start = (personId: string): Climb => ({ personId, adoptive: false, generations: 0 });
  const queue: [Climb, Climb][] = [[start(fromId), start(toId)]];

  for (const [up, down] of queue) {
    if (up.personId === down.personId) {
      paths.push(toPath(up, down));
      continue;
    }
    const moveUp = rankOf(up.personId) >= rankOf(down.personId);
    const mover = moveUp ? up : down;
    if (mover.generations >= MAX_GENERATIONS) continue;
    for (const link of lineageParents(index, mover.personId)) {
      if (!isUseful(link.parentId)) continue;
      const moved: Climb = {
        personId: link.parentId,
        adoptive: link.type === 'adoptive',
        generations: mover.generations + 1,
        previous: mover,
      };
      const next: [Climb, Climb] = moveUp ? [moved, down] : [up, moved];
      const key = JSON.stringify(
        next.map((climb) => [
          climb.personId,
          climb.previous?.personId,
          climb.generations,
          usesAdoption(climb),
        ]),
      );
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  return paths;
}
