import { emptyTree } from '../src/model/types.ts';
import type { FamilyTree, FuzzyDate, ParentType, Partnership, Person } from '../src/model/types.ts';

export function exact(date: string): FuzzyDate {
  return { kind: 'exact', date };
}

/** Builds fictional trees. Ids double as names, and "f:" or "m:" sets the gender. */
export class TreeBuilder {
  readonly tree: FamilyTree = emptyTree();

  person(id: string, details: Partial<Person> = {}): this {
    this.tree.people.push({ id, displayName: id, lifeStatus: 'unknown', ...details });
    return this;
  }

  /** Adds people from a list such as "f:Ada m:Ben Cas". */
  people(list: string): this {
    for (const entry of list.trim().split(/\s+/)) {
      const [prefix, name] = entry.split(':') as [string, string | undefined];
      if (name === undefined) this.person(prefix);
      else this.person(name, { gender: prefix === 'f' ? 'female' : 'male' });
    }
    return this;
  }

  parents(childId: string, parentIds: string, type: ParentType = 'biological'): this {
    for (const parentId of parentIds.trim().split(/\s+/)) {
      this.tree.parentLinks.push({ id: `${parentId}>${childId}`, parentId, childId, type });
    }
    return this;
  }

  couple(first: string, second: string, details: Partial<Partnership> = {}): this {
    const id = `${first}+${second}`;
    this.tree.partnerships.push({ id, partnerIds: [first, second], type: 'marriage', ...details });
    return this;
  }
}

/** A small repeatable random generator, so a failure can be reproduced. */
function randomiser(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * limit);
  };
}

export function randomFamily(seed: number, generations: number, size: number): FamilyTree {
  const random = randomiser(seed);
  const builder = new TreeBuilder();
  for (let generation = 0; generation < generations; generation += 1) {
    for (let place = 0; place < size; place += 1) {
      const id = `${generation}-${place}`;
      builder.person(id, { gender: random(2) === 0 ? 'female' : 'male' });
      if (generation === 0) continue;
      const first = random(size);
      const second = (first + 1 + random(size - 1)) % size;
      const type = random(8) === 0 ? 'adoptive' : 'biological';
      builder.parents(id, `${generation - 1}-${first} ${generation - 1}-${second}`, type);
      if (random(2) === 0) builder.couple(`${generation - 1}-${first}`, `${generation - 1}-${second}`);
    }
  }
  return builder.tree;
}
