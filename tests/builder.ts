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
