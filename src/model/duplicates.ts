import { dateBounds, definitelyBefore } from './dates.ts';
import type { FamilyTree, Person } from './types.ts';

/** Shorter names must match exactly, because one letter often makes a different name. */
const MIN_LENGTH_FOR_TYPO = 5;

/**
 * Removes Latin accents, case, punctuation and extra spaces.
 * Other combining marks stay, because they are vowels in scripts such as Malayalam and Devanagari.
 */
export function normaliseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/** Nicknames are left out, since many relatives share the same one. */
function comparableNames(person: Person): Set<string> {
  const { displayName, givenName, familyName, birthName, alternativeNames = [] } = person;
  const names = [displayName, ...alternativeNames.map((name) => name.text)];
  if (givenName && familyName) names.push(`${givenName} ${familyName}`);
  if (givenName && birthName) names.push(`${givenName} ${birthName}`);
  return new Set(names.map(normaliseName).filter((name) => name !== ''));
}

/** True when one added, removed or replaced character turns `a` into `b`. */
function differsByOneCharacter(a: string, b: string): boolean {
  const [shorter, longer] = [[...a], [...b]].sort((x, y) => x.length - y.length) as [string[], string[]];
  if (longer.length - shorter.length > 1) return false;
  let start = 0;
  while (start < shorter.length && shorter[start] === longer[start]) start += 1;
  const skip = longer.length === shorter.length ? 1 : 0;
  return shorter.slice(start + skip).join('') === longer.slice(start + 1).join('');
}

function namesMatch(a: string, b: string): boolean {
  if (a === b) return true;
  return Math.min(a.length, b.length) >= MIN_LENGTH_FOR_TYPO && differsByOneCharacter(a, b);
}

function birthsCouldMatch(a: Person, b: Person): boolean {
  const first = a.birth?.date && dateBounds(a.birth.date);
  const second = b.birth?.date && dateBounds(b.birth.date);
  if (!first || !second) return true;
  return !definitelyBefore(first, second) && !definitelyBefore(second, first);
}

/** People who may already be the given person, judged by similar names and compatible births. */
export function findLikelyDuplicates(tree: FamilyTree, candidate: Person): Person[] {
  const candidateNames = [...comparableNames(candidate)];
  return tree.people.filter(
    (person) =>
      person.id !== candidate.id &&
      birthsCouldMatch(person, candidate) &&
      [...comparableNames(person)].some((name) => candidateNames.some((other) => namesMatch(name, other))),
  );
}
