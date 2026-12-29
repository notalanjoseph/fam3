import type { NewRelative } from '../model/edits.ts';
import type { EndReason, Gender, LifeStatus, ParentType, PartnershipType } from '../model/types.ts';

export const PARENT_TYPE_OPTIONS: [ParentType, string][] = [
  ['biological', 'Biological'],
  ['adoptive', 'Adoptive'],
  ['step', 'Step'],
  ['guardian', 'Guardian'],
  ['unknown', 'Not sure'],
];

export const PARTNERSHIP_TYPE_OPTIONS: [PartnershipType, string][] = [
  ['marriage', 'Marriage'],
  ['partnership', 'Unmarried partners'],
  ['unknown', 'Not sure'],
];

export const END_REASON_OPTIONS: [EndReason | '', string][] = [
  ['', 'Has not ended'],
  ['divorce', 'Divorce'],
  ['separation', 'Separation'],
  ['annulment', 'Annulment'],
  ['death', 'Death'],
  ['unknown', 'Ended, not sure how'],
];

export const GENDER_OPTIONS: [Gender | '', string][] = [
  ['', 'Not recorded'],
  ['female', 'Female'],
  ['male', 'Male'],
  ['other', 'Other'],
];

export const LIFE_STATUS_OPTIONS: [LifeStatus, string][] = [
  ['unknown', 'Not sure'],
  ['living', 'Living'],
  ['deceased', 'Deceased'],
];

/** A shortcut for adding a relative. The gender is only a starting value, and stays editable. */
export interface RelativeChoice {
  label: string;
  kind: NewRelative['kind'];
  gender?: Gender;
}

export const RELATIVE_CHOICES: RelativeChoice[] = [
  { label: 'Mother', kind: 'parent', gender: 'female' },
  { label: 'Father', kind: 'parent', gender: 'male' },
  { label: 'Sister', kind: 'sibling', gender: 'female' },
  { label: 'Brother', kind: 'sibling', gender: 'male' },
  { label: 'Partner', kind: 'partner' },
  { label: 'Daughter', kind: 'child', gender: 'female' },
  { label: 'Son', kind: 'child', gender: 'male' },
];
