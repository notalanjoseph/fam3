import { dateBounds } from './dates.ts';
import { normaliseName } from './duplicates.ts';
import type { CalendarDate, FamilyTree, FuzzyDate, Person } from './types.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatCalendarDate(date: CalendarDate): string {
  const [year, month, day] = date.split('-');
  return [day && Number(day), month && MONTHS[Number(month) - 1], year].filter(Boolean).join(' ');
}

export function formatDate(date: FuzzyDate): string {
  if (date.kind === 'range') return `${formatCalendarDate(date.from)} to ${formatCalendarDate(date.to)}`;
  const text = formatCalendarDate(date.date);
  return date.kind === 'exact' ? text : `${date.kind} ${text}`;
}

function shortYear(date: FuzzyDate): string {
  if (date.kind === 'range') return `${date.from.slice(0, 4)}/${date.to.slice(0, 4)}`;
  const prefix = { exact: '', about: 'c. ', before: 'before ', after: 'after ' }[date.kind];
  return prefix + date.date.slice(0, 4);
}

/** A short line for cards, such as "1950 to 2020" or "born 1980". */
export function formatLifespan({ birth, death, lifeStatus }: Person): string {
  const born = birth?.date && shortYear(birth.date);
  const died = death?.date && shortYear(death.date);
  if (born && died) return `${born} to ${died}`;
  if (died) return `died ${died}`;
  if (lifeStatus === 'deceased') return born ? `born ${born}, deceased` : 'deceased';
  return born ? `born ${born}` : '';
}

/** The name with the years, for places where the years appear only on request. */
export function describePerson(person: Person): string {
  return [person.displayName, formatLifespan(person)].filter(Boolean).join(', ');
}

export function compareNames(a: Person, b: Person): number {
  return a.displayName.localeCompare(b.displayName) || (a.id < b.id ? -1 : 1);
}

/** Oldest first. People without a birth date come last, by name. */
export function compareByBirth(a: Person, b: Person): number {
  const birth = (person: Person) => (person.birth?.date && dateBounds(person.birth.date)?.latest) ?? Infinity;
  const [first, second] = [birth(a), birth(b)];
  return first === second ? compareNames(a, b) : first - second;
}

/** Finds people by any of their names. Names that start with the text come first. */
export function searchPeople(tree: FamilyTree, query: string, limit = 8): Person[] {
  const wanted = normaliseName(query);
  if (wanted === '') return [];
  const matches: { person: Person; starts: boolean }[] = [];
  for (const person of tree.people) {
    const { displayName, givenName, familyName, birthName, nickname, alternativeNames = [] } = person;
    const names = [displayName, givenName, familyName, birthName, nickname, ...alternativeNames.map((n) => n.text)]
      .filter((name) => name !== undefined)
      .map(normaliseName);
    if (names.some((name) => name.includes(wanted))) {
      matches.push({ person, starts: names.some((name) => name.startsWith(wanted)) });
    }
  }
  return matches
    .sort((a, b) => Number(b.starts) - Number(a.starts) || compareNames(a.person, b.person))
    .slice(0, limit)
    .map(({ person }) => person);
}
