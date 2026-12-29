import type { CalendarDate, FuzzyDate } from './types.ts';

/**
 * The earliest and latest days a date could mean, as YYYYMMDD numbers.
 * Open ends are infinite.
 */
export interface DateBounds {
  earliest: number;
  latest: number;
}

/** "About" is treated as this many years either way. */
const ABOUT_MARGIN_YEARS = 5;
const YEAR = 10_000;

function calendarBounds(date: CalendarDate): DateBounds | undefined {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(date);
  if (!match) return undefined;
  const year = Number(match[1]);
  if (year === 0) return undefined;
  if (match[2] === undefined) return { earliest: year * YEAR + 101, latest: year * YEAR + 1231 };

  const month = Number(match[2]);
  if (month < 1 || month > 12) return undefined;
  const base = year * YEAR + month * 100;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lastDay = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  if (match[3] === undefined) return { earliest: base + 1, latest: base + lastDay };

  const day = Number(match[3]);
  if (day < 1 || day > lastDay) return undefined;
  return { earliest: base + day, latest: base + day };
}

/** Returns undefined when the date is malformed or a range runs backwards. */
export function dateBounds(date: FuzzyDate): DateBounds | undefined {
  if (date.kind === 'range') {
    const from = calendarBounds(date.from);
    const to = calendarBounds(date.to);
    if (!from || !to || from.earliest > to.latest) return undefined;
    return { earliest: from.earliest, latest: to.latest };
  }
  const bounds = calendarBounds(date.date);
  if (!bounds) return undefined;
  const margin = ABOUT_MARGIN_YEARS * YEAR;
  switch (date.kind) {
    case 'exact':
      return bounds;
    case 'about':
      return { earliest: bounds.earliest - margin, latest: bounds.latest + margin };
    case 'before':
      return { earliest: -Infinity, latest: bounds.latest };
    case 'after':
      return { earliest: bounds.earliest, latest: Infinity };
  }
}

/** True only when every possible reading of `a` falls before every reading of `b`. */
export function definitelyBefore(a: DateBounds, b: DateBounds): boolean {
  return a.latest < b.earliest;
}

/** Fewest whole years that could separate two dates. */
export function minYearsBetween(from: DateBounds, to: DateBounds): number {
  return Math.floor((to.earliest - from.latest) / YEAR);
}

/** Most whole years that could separate two dates. */
export function maxYearsBetween(from: DateBounds, to: DateBounds): number {
  return Math.floor((to.latest - from.earliest) / YEAR);
}
