import { dateBounds } from './dates.ts';
import {
  END_REASONS,
  FORMAT_VERSION,
  GENDERS,
  LIFE_STATUSES,
  PARENT_TYPES,
  PARTNERSHIP_TYPES,
  PRIVATE_FIELDS,
} from './types.ts';
import type { FamilyTree, FuzzyDate } from './types.ts';

/** The file is not valid family data. `problems` lists every fault found. */
export class TreeFormatError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`The family data could not be read: ${problems.join('; ')}`);
    this.name = 'TreeFormatError';
    this.problems = problems;
  }
}

/** The file was saved by a newer app, so this one must not load or overwrite it. */
export class NewerFormatError extends Error {
  constructor(version: number) {
    super(`The family data uses format ${version}, but this app only supports ${FORMAT_VERSION}.`);
    this.name = 'NewerFormatError';
  }
}

type Check = (value: unknown, path: string, problems: string[]) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const text: Check = (value, path, problems) => {
  if (typeof value !== 'string') problems.push(`${path} must be text`);
};

const id: Check = (value, path, problems) => {
  if (typeof value !== 'string' || value === '') problems.push(`${path} must be a non-empty id`);
};

const flag: Check = (value, path, problems) => {
  if (typeof value !== 'boolean') problems.push(`${path} must be true or false`);
};

const wholeNumber: Check = (value, path, problems) => {
  if (!Number.isInteger(value)) problems.push(`${path} must be a whole number`);
};

/** A flat file name only, so a path can never point outside the photos folder. */
const photoPath: Check = (value, path, problems) => {
  if (typeof value !== 'string' || !/^photos\/[A-Za-z0-9_-]+(\.[A-Za-z0-9]+)?$/.test(value)) {
    problems.push(`${path} must be a file directly inside photos/`);
  }
};

function oneOf(options: readonly string[]): Check {
  return (value, path, problems) => {
    if (typeof value !== 'string' || !options.includes(value)) {
      problems.push(`${path} must be one of: ${options.join(', ')}`);
    }
  };
}

function listOf(check: Check, length?: number): Check {
  return (value, path, problems) => {
    if (!Array.isArray(value)) {
      problems.push(`${path} must be a list`);
      return;
    }
    if (length !== undefined && value.length !== length) {
      problems.push(`${path} must have ${length} entries`);
    }
    value.forEach((item, position) => check(item, `${path}[${position}]`, problems));
  };
}

/** Unknown fields are refused, because saving would otherwise silently drop or misread them. */
function record(required: Record<string, Check>, optional: Record<string, Check> = {}): Check {
  const checks = new Map([...Object.entries(required), ...Object.entries(optional)]);
  return (value, path, problems) => {
    if (!isRecord(value)) {
      problems.push(`${path} must be an object`);
      return;
    }
    for (const key of Object.keys(required)) {
      if (!Object.hasOwn(value, key)) problems.push(`${path}.${key} is missing`);
    }
    for (const [key, item] of Object.entries(value)) {
      const check = checks.get(key);
      if (check) check(item, `${path}.${key}`, problems);
      else problems.push(`${path}.${key} is not a known field`);
    }
  };
}

const singleDate = record({ kind: oneOf(['exact', 'about', 'before', 'after']), date: text });
const rangeDate = record({ kind: oneOf(['range']), from: text, to: text });

const fuzzyDate: Check = (value, path, problems) => {
  const before = problems.length;
  const shape = isRecord(value) && value['kind'] === 'range' ? rangeDate : singleDate;
  shape(value, path, problems);
  if (problems.length === before && !dateBounds(value as FuzzyDate)) {
    problems.push(`${path} is not a real date`);
  }
};

const lifeEvent = record({}, { date: fuzzyDate, place: text });

const treeShape = record(
  {
    formatVersion: wholeNumber,
    people: listOf(
      record(
        { id, displayName: text, lifeStatus: oneOf(LIFE_STATUSES) },
        {
          givenName: text,
          familyName: text,
          birthName: text,
          nickname: text,
          alternativeNames: listOf(record({ text }, { description: text })),
          gender: oneOf(GENDERS),
          birth: lifeEvent,
          death: lifeEvent,
          notes: text,
          photo: photoPath,
          privateFields: listOf(oneOf(PRIVATE_FIELDS)),
        },
      ),
    ),
    parentLinks: listOf(
      record(
        { id, parentId: id, childId: id, type: oneOf(PARENT_TYPES) },
        { notes: text, private: flag },
      ),
    ),
    partnerships: listOf(
      record(
        { id, partnerIds: listOf(id, 2), type: oneOf(PARTNERSHIP_TYPES) },
        {
          start: lifeEvent,
          end: record({ reason: oneOf(END_REASONS) }, { date: fuzzyDate }),
          notes: text,
          private: flag,
        },
      ),
    ),
  },
  { startPersonId: id },
);

/**
 * Reads family.json and checks its shape.
 * Run validateTree on the result to check that the facts make sense.
 */
export function parseTree(json: string): FamilyTree {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new TreeFormatError(['the file is not valid JSON']);
  }
  const version = isRecord(value) ? value['formatVersion'] : undefined;
  if (typeof version === 'number' && version > FORMAT_VERSION) throw new NewerFormatError(version);

  const problems: string[] = [];
  treeShape(value, 'tree', problems);
  if (typeof version === 'number' && version < FORMAT_VERSION) {
    problems.push(`format ${version} is not supported`);
  }
  if (problems.length > 0) throw new TreeFormatError(problems);
  return value as FamilyTree;
}

const LEADING_KEYS = ['formatVersion', 'id', 'displayName'];

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareKeys(a: string, b: string): number {
  const rank = (key: string) => {
    const position = LEADING_KEYS.indexOf(key);
    return position === -1 ? LEADING_KEYS.length : position;
  };
  return rank(a) - rank(b) || compareText(a, b);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;
  const entries = Object.entries(value).sort(([a], [b]) => compareKeys(a, b));
  return Object.fromEntries(entries.map(([key, item]) => [key, sortKeys(item)]));
}

function sortById<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareText(a.id, b.id));
}

/** Equal trees always produce identical text, which keeps Git diffs small. */
export function serialiseTree(tree: FamilyTree): string {
  const ordered = {
    ...tree,
    people: sortById(tree.people),
    parentLinks: sortById(tree.parentLinks),
    partnerships: sortById(tree.partnerships),
  };
  return `${JSON.stringify(sortKeys(ordered), null, 2)}\n`;
}
