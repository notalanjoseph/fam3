import type { Changes } from './edits.ts';
import { PRIVATE_FIELDS } from './types.ts';
import type { FamilyTree, FuzzyDate, LifeEvent, ParentLink, Partnership, Person, PrivateField } from './types.ts';

export function isPrivate(person: Person, field: PrivateField): boolean {
  return person.privateFields?.includes(field) ?? false;
}

/** The changes that mark one field as private or not. */
export function privacyChange(person: Person, field: PrivateField, hide: boolean): Changes<Person> {
  const fields = PRIVATE_FIELDS.filter((name) => (name === field ? hide : isPrivate(person, name)));
  return { privateFields: fields.length > 0 ? fields : undefined };
}

function yearOnly(date: FuzzyDate): FuzzyDate {
  if (date.kind === 'range') return { ...date, from: date.from.slice(0, 4), to: date.to.slice(0, 4) };
  return { ...date, date: date.date.slice(0, 4) };
}

function redactEvent({ date }: LifeEvent): LifeEvent {
  return date ? { date: yearOnly(date) } : {};
}

function redactPerson(person: Person): Person {
  if (!person.privateFields) return person;
  const result: Person = { ...person };
  for (const field of person.privateFields) {
    // Years of birth and death stay visible, because they help tell relatives apart.
    if (field === 'birth' || field === 'death') {
      const event = person[field];
      if (event) result[field] = redactEvent(event);
    } else {
      delete result[field];
    }
  }
  return result;
}

function redactLink(link: ParentLink): ParentLink {
  if (!link.private) return link;
  const { id, parentId, childId } = link;
  return { id, parentId, childId, type: 'unknown', private: true };
}

function redactPartnership(partnership: Partnership): Partnership {
  if (!partnership.private) return partnership;
  const { id, partnerIds } = partnership;
  return { id, partnerIds, type: 'unknown', private: true };
}

/**
 * A copy without private details, for showing on screen.
 * Connections stay, but a private link does not reveal its type, such as an adoption.
 */
export function redactTree(tree: FamilyTree): FamilyTree {
  return {
    ...tree,
    people: tree.people.map(redactPerson),
    parentLinks: tree.parentLinks.map(redactLink),
    partnerships: tree.partnerships.map(redactPartnership),
  };
}
