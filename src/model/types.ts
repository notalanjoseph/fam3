/** Version of the family.json format. Increase it whenever stored data changes shape. */
export const FORMAT_VERSION = 1;

/** A calendar date with only the known parts: YYYY, YYYY-MM or YYYY-MM-DD. */
export type CalendarDate = string;

export type FuzzyDate =
  | { kind: 'exact' | 'about' | 'before' | 'after'; date: CalendarDate }
  | { kind: 'range'; from: CalendarDate; to: CalendarDate };

export interface LifeEvent {
  date?: FuzzyDate;
  place?: string;
}

export const GENDERS = ['female', 'male', 'other'] as const;
export type Gender = (typeof GENDERS)[number];

export const LIFE_STATUSES = ['living', 'deceased', 'unknown'] as const;
export type LifeStatus = (typeof LIFE_STATUSES)[number];

export const PRIVATE_FIELDS = [
  'givenName',
  'familyName',
  'birthName',
  'nickname',
  'alternativeNames',
  'gender',
  'birth',
  'death',
  'notes',
  'photo',
] as const;
export type PrivateField = (typeof PRIVATE_FIELDS)[number];

export interface AlternativeName {
  text: string;
  /** For example "Malayalam script" or "spelling on passport". */
  description?: string;
}

export interface Person {
  id: string;
  displayName: string;
  givenName?: string;
  familyName?: string;
  /** Family name at birth, when it differs from the current one. */
  birthName?: string;
  nickname?: string;
  alternativeNames?: AlternativeName[];
  gender?: Gender;
  lifeStatus: LifeStatus;
  birth?: LifeEvent;
  /** Only allowed when lifeStatus is "deceased". Absent means the details are unknown. */
  death?: LifeEvent;
  notes?: string;
  /** Path inside the data repo, such as photos/abc.jpg. */
  photo?: string;
  privateFields?: PrivateField[];
}

export const PARENT_TYPES = ['biological', 'adoptive', 'step', 'guardian', 'unknown'] as const;
export type ParentType = (typeof PARENT_TYPES)[number];

export interface ParentLink {
  id: string;
  parentId: string;
  childId: string;
  type: ParentType;
  notes?: string;
  private?: boolean;
}

export const PARTNERSHIP_TYPES = ['marriage', 'civil-union', 'partnership', 'unknown'] as const;
export type PartnershipType = (typeof PARTNERSHIP_TYPES)[number];

export const END_REASONS = ['divorce', 'separation', 'annulment', 'death', 'unknown'] as const;
export type EndReason = (typeof END_REASONS)[number];

export interface Partnership {
  id: string;
  partnerIds: [string, string];
  type: PartnershipType;
  start?: LifeEvent;
  end?: { reason: EndReason; date?: FuzzyDate };
  notes?: string;
  private?: boolean;
}

export interface FamilyTree {
  formatVersion: number;
  /** The person shown when the app opens. */
  startPersonId?: string;
  people: Person[];
  parentLinks: ParentLink[];
  partnerships: Partnership[];
}

export function emptyTree(): FamilyTree {
  return { formatVersion: FORMAT_VERSION, people: [], parentLinks: [], partnerships: [] };
}
