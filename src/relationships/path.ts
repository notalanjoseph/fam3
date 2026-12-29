export type LinkKind =
  | 'parent'
  | 'child'
  | 'partner'
  | 'step-parent'
  | 'step-child'
  | 'guardian'
  | 'ward';

/** One move along a path: `personId` is the `link` of the person before. */
export interface Step {
  link: LinkKind;
  personId: string;
  /** Set on parent and child steps that follow an adoptive link. */
  adoptive?: boolean;
}

export interface Path {
  startId: string;
  steps: Step[];
}

const OPPOSITE: Record<LinkKind, LinkKind> = {
  parent: 'child',
  child: 'parent',
  partner: 'partner',
  'step-parent': 'step-child',
  'step-child': 'step-parent',
  guardian: 'ward',
  ward: 'guardian',
};

export function endOf(path: Path): string {
  return path.steps.at(-1)?.personId ?? path.startId;
}

export function peopleOn(path: Path): string[] {
  return [path.startId, ...path.steps.map((step) => step.personId)];
}

export function reversePath(path: Path): Path {
  const people = peopleOn(path);
  const steps = path.steps.map((step, position): Step => ({
    ...step,
    link: OPPOSITE[step.link],
    personId: people[position]!,
  }));
  return { startId: endOf(path), steps: steps.reverse() };
}

export function joinPaths(first: Path, second: Path): Path {
  return { startId: first.startId, steps: [...first.steps, ...second.steps] };
}
