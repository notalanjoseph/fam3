import { useState } from 'preact/hooks';
import { formatLifespan } from '../model/display.ts';
import { findLikelyDuplicates } from '../model/duplicates.ts';
import { addRelative, childrenWithOneParent, createPerson, updatePerson } from '../model/edits.ts';
import type { NewRelative } from '../model/edits.ts';
import { isPrivate } from '../model/privacy.ts';
import { indexTree, isFormer, isLineage, otherPartner } from '../model/tree-index.ts';
import type { FamilyTree, Gender, ParentType, PartnershipType, Person } from '../model/types.ts';
import type { Issue } from '../model/validate.ts';
import { SelectField } from './fields.tsx';
import { GENDER_OPTIONS, PARENT_TYPE_OPTIONS, PARTNERSHIP_TYPE_OPTIONS } from './options.ts';
import type { RelativeChoice } from './options.ts';
import { PersonPicker } from './person-picker.tsx';

const LINK_LABELS = {
  parent: 'Kind of parent',
  child: 'How the child is linked',
  sibling: 'How they are linked to the shared parents',
};

/** Only a starting value for the form, where it can be changed. */
function usualPartnerGender({ gender }: Person): Gender | '' {
  if (gender === 'female') return 'male';
  if (gender === 'male') return 'female';
  return '';
}

interface AddRelativeProps {
  tree: FamilyTree;
  anchor: Person;
  choice: RelativeChoice;
  showPrivate: boolean;
  apply: (tree: FamilyTree) => Issue[];
  onClose: () => void;
}

export function AddRelative({ tree, anchor, choice, showPrivate, apply, onClose }: AddRelativeProps) {
  const { kind } = choice;
  const startingGender = choice.gender ?? (kind === 'partner' ? usualPartnerGender(anchor) : '');
  const index = indexTree(tree);
  const nameOf = (id: string) => index.people.get(id)?.displayName ?? '';
  const parentLinks = index.parentLinksOf(anchor.id);
  const parentIds = parentLinks.filter((link) => isLineage(link.type)).map((link) => link.parentId);
  const biologicalCount = parentLinks.filter((link) => link.type === 'biological').length;
  const current = index.partnershipsOf(anchor.id).filter((partnership) => !isFormer(partnership));
  const partnerIds = [...new Set(index.partnershipsOf(anchor.id).map((p) => otherPartner(p, anchor.id)))];

  const [name, setName] = useState('');
  const [gender, setGender] = useState(startingGender);
  const [source, setSource] = useState<'new' | 'existing'>('new');
  const [existing, setExisting] = useState<Person>();
  const [type, setType] = useState<ParentType>(kind === 'parent' && biologicalCount >= 2 ? 'step' : 'biological');
  const [partnershipType, setPartnershipType] = useState<PartnershipType>('marriage');
  const [otherParentId, setOtherParentId] = useState(current.length === 1 ? otherPartner(current[0]!, anchor.id) : '');
  const [sharedIds, setSharedIds] = useState(parentIds);
  const [married, setMarried] = useState(false);
  const [untickedIds, setUntickedIds] = useState<string[]>([]);
  const [childLinkType, setChildLinkType] = useState<ParentType | ''>('');
  const [errors, setErrors] = useState<string[]>([]);

  if (kind === 'sibling' && parentIds.length === 0) {
    return (
      <div class="box">
        <p>Siblings are connected through a parent. Add a parent of {anchor.displayName} first.</p>
        <button type="button" onClick={onClose}>Close</button>
      </div>
    );
  }

  const duplicates = source === 'existing' || name.trim() === '' ? [] : findLikelyDuplicates(tree, createPerson(name));
  const choose = (next: 'new' | 'existing', person?: Person) => {
    setSource(next);
    setExisting(person);
    setGender(person?.gender ?? startingGender);
    setErrors([]);
  };
  const sharedChildIds = kind === 'partner' ? childrenWithOneParent(tree, anchor.id, existing?.id) : [];
  const genderHidden = existing !== undefined && !showPrivate && isPrivate(existing, 'gender');
  const describe = (): NewRelative => {
    switch (kind) {
      case 'parent':
        return { kind, type, ...(married && parentIds.length === 1 && { marriedToId: parentIds[0]! }) };
      case 'child':
        return { kind, type, ...(otherParentId && { otherParentId }) };
      case 'sibling':
        return { kind, type, parentIds: sharedIds };
      case 'partner':
        return {
          kind,
          type: partnershipType,
          childIds: sharedChildIds.filter((id) => !untickedIds.includes(id)),
          ...(childLinkType && { childLinkType }),
        };
    }
  };
  const submit = (event: Event) => {
    event.preventDefault();
    if (kind === 'sibling' && sharedIds.length === 0) {
      setErrors(['Choose at least one shared parent.']);
      return;
    }
    if (source === 'existing' && !existing) {
      setErrors(['Search for the person and choose them from the list.']);
      return;
    }
    const person = source === 'existing' && existing ? existing : createPerson(name, gender ? { gender } : {});
    // For someone already in the tree, this stores the gender shown in the form.
    const base = genderHidden ? tree : updatePerson(tree, person.id, { gender: gender || undefined });
    const problems = apply(addRelative(base, anchor.id, describe(), person)).map((issue) => issue.message);
    if (problems.length > 0) setErrors(problems);
    else onClose();
  };

  return (
    <form class="box" onSubmit={submit}>
      <h3>Add a {kind} of {anchor.displayName}</h3>
      {tree.people.length > 1 && (
        <fieldset class="choices">
          <legend>Who are you adding?</legend>
          <label class="check">
            <input type="radio" name="source" checked={source === 'new'} onChange={() => choose('new')} />
            Someone new
          </label>
          <label class="check">
            <input type="radio" name="source" checked={source === 'existing'} onChange={() => choose('existing')} />
            Someone already in the tree
          </label>
        </fieldset>
      )}
      {source === 'new' && (
        <>
          <div class="field">
            <label for="new-name">Name</label>
            <input id="new-name" type="text" required autofocus autocomplete="off" value={name} onInput={(event) => setName(event.currentTarget.value)} />
          </div>
          {duplicates.length > 0 && (
            <div class="notice">
              Possibly already in the tree:
              {duplicates.slice(0, 3).map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => choose('existing', person)}
                >
                  Use {person.displayName} {formatLifespan(person)}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {source === 'existing' && existing && (
        <p class="chosen">
          <strong>{existing.displayName}</strong> <small>{formatLifespan(existing)}</small>{' '}
          <button type="button" onClick={() => choose('existing')}>Change</button>
        </p>
      )}
      {source === 'existing' && !existing && (
        <>
          <p class="muted">This links the two people, without creating a second copy.</p>
          <PersonPicker tree={tree} label="Search for the person" showLabel excludeId={anchor.id} onPick={(person) => choose('existing', person)} />
        </>
      )}

      {(source === 'new' || existing) && !genderHidden && (
        <SelectField label="Gender" value={gender} options={GENDER_OPTIONS} onCommit={(value) => (setGender(value), [])} />
      )}
      {kind === 'partner' ? (
        <SelectField label="Partnership" value={partnershipType} options={PARTNERSHIP_TYPE_OPTIONS} onCommit={(value) => (setPartnershipType(value), [])} />
      ) : (
        <SelectField label={LINK_LABELS[kind]} value={type} options={PARENT_TYPE_OPTIONS} onCommit={(value) => (setType(value), [])} />
      )}
      {sharedChildIds.length > 0 && (
        <fieldset>
          <legend>Also a parent of</legend>
          {sharedChildIds.map((id) => (
            <label key={id} class="check">
              <input
                type="checkbox"
                checked={!untickedIds.includes(id)}
                onChange={(event) =>
                  setUntickedIds(event.currentTarget.checked ? untickedIds.filter((other) => other !== id) : [...untickedIds, id])
                }
              />
              {nameOf(id)}
            </label>
          ))}
          <SelectField
            label="Linked as"
            value={childLinkType}
            options={[['', `Same as ${anchor.displayName}`], ...PARENT_TYPE_OPTIONS]}
            onCommit={(value) => (setChildLinkType(value), [])}
          />
        </fieldset>
      )}
      {kind === 'child' && partnerIds.length > 0 && (
        <SelectField
          label="Other parent"
          value={otherParentId}
          options={[['', 'Not recorded'], ...partnerIds.map((id): [string, string] => [id, nameOf(id)])]}
          onCommit={(value) => (setOtherParentId(value), [])}
        />
      )}
      {kind === 'parent' && parentIds.length === 1 && (
        <label class="check">
          <input type="checkbox" checked={married} onChange={(event) => setMarried(event.currentTarget.checked)} />
          Married to {nameOf(parentIds[0]!)}
        </label>
      )}
      {kind === 'sibling' && (
        <fieldset>
          <legend>Shared parents</legend>
          {parentIds.map((id) => (
            <label key={id} class="check">
              <input
                type="checkbox"
                checked={sharedIds.includes(id)}
                onChange={(event) =>
                  setSharedIds(event.currentTarget.checked ? [...sharedIds, id] : sharedIds.filter((shared) => shared !== id))
                }
              />
              {nameOf(id)}
            </label>
          ))}
        </fieldset>
      )}

      {errors.length > 0 && <p class="error" role="alert">Not added. {errors.join(' ')}</p>}
      <div class="row">
        <button class="primary">Add</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
