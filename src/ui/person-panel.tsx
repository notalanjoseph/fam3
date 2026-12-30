import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { formatLifespan } from '../model/display.ts';
import {
  removeParentLink,
  removePartnership,
  removePerson,
  tidyEvent,
  updateParentLink,
  updatePartnership,
  updatePerson,
} from '../model/edits.ts';
import type { Changes } from '../model/edits.ts';
import { indexTree, otherPartner } from '../model/tree-index.ts';
import { isPrivate, privacyChange } from '../model/privacy.ts';
import type { AlternativeName, FamilyTree, LifeEvent, ParentLink, Partnership, Person, PrivateField } from '../model/types.ts';
import { validateTree } from '../model/validate.ts';
import type { Issue } from '../model/validate.ts';
import { findRelationships } from '../relationships/finder.ts';
import { AddRelative } from './add-relative.tsx';
import { Avatar } from './avatar.tsx';
import type { LoadPhoto } from './avatar.tsx';
import { DateField, SelectField, TextField } from './fields.tsx';
import { Icon } from './icons.tsx';
import {
  END_REASON_OPTIONS,
  GENDER_OPTIONS,
  LIFE_STATUS_OPTIONS,
  PARENT_TYPE_OPTIONS,
  PARTNERSHIP_TYPE_OPTIONS,
  RELATIVE_CHOICES,
} from './options.ts';
import type { RelativeChoice } from './options.ts';
import { shrinkPhoto } from './shrink-photo.ts';
import { PersonPicker } from './person-picker.tsx';

interface PanelProps {
  /** Closes the details to show the full tree. */
  onClose: () => void;
  tree: FamilyTree;
  /** The tree without private details, unless they are being shown. */
  visibleTree: FamilyTree;
  showPrivate: boolean;
  addPhoto: (photo: Blob) => Promise<string>;
  loadPhoto: LoadPhoto;
  person: Person;
  apply: (tree: FamilyTree) => Issue[];
  onFocus: (personId: string) => void;
}

type Store = (tree: FamilyTree) => string[];

function LockButton({ what, locked, onToggle }: { what: string; locked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      class="lock"
      aria-pressed={locked}
      aria-label={`Keep ${what} private`}
      title={locked ? 'Private. Click to always show.' : 'Always shown. Click to make private.'}
      onClick={onToggle}
    >
      {locked ? '🔒' : '🔓'}
    </button>
  );
}

function PhotoEditor({ person, store, tree, addPhoto }: { person: Person; tree: FamilyTree; store: Store; addPhoto: PanelProps['addPhoto'] }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef({ store, tree });
  latest.current = { store, tree };
  const choose = async (event: { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setProblem('');
    try {
      const photo = await addPhoto(await shrinkPhoto(file));
      // The tree may have changed while the picture was being prepared.
      latest.current.store(updatePerson(latest.current.tree, person.id, { photo }));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The photo could not be added.');
    }
    input.value = '';
    setBusy(false);
  };
  return (
    <>
      <div class="row">
        <label class="button">
          {busy ? 'Preparing…' : person.photo ? 'Change photo' : 'Add photo'}
          <input type="file" accept="image/*" class="visually-hidden" disabled={busy} onChange={choose} />
        </label>
        {person.photo && <button type="button" onClick={() => store(updatePerson(tree, person.id, { photo: undefined }))}>Remove photo</button>}
      </div>
      {problem && <p class="error" role="alert">{problem}</p>}
    </>
  );
}

function EventFields({ label, event, onCommit }: { label: string; event: LifeEvent | undefined; onCommit: (event: LifeEvent | undefined) => string[] }) {
  return (
    <>
      <DateField label={`${label} date`} value={event?.date} onCommit={(date) => onCommit(tidyEvent({ ...(event?.place && { place: event.place }), ...(date && { date }) }))} />
      <TextField label={`${label} place`} value={event?.place ?? ''} onCommit={(place) => onCommit(tidyEvent({ ...event, place }))} />
    </>
  );
}

function OtherNames({ names, onCommit }: { names: AlternativeName[]; onCommit: (names: AlternativeName[]) => string[] }) {
  const replace = (position: number, changes: Partial<AlternativeName>) =>
    onCommit(
      names
        .map((name, at) => (at === position ? { ...name, ...changes } : name))
        .filter((name) => name.text !== '')
        .map(({ text, description }) => ({ text, ...(description && { description }) })),
    );
  return (
    <fieldset>
      <legend>Other names, spellings and scripts</legend>
      {names.map((name, position) => (
        <div class="pair" key={position}>
          <TextField label="Name" value={name.text} onCommit={(text) => replace(position, { text })} />
          <TextField label="Description" value={name.description ?? ''} onCommit={(description) => replace(position, { description })} />
        </div>
      ))}
      <TextField key={`new-${names.length}`} label="Add another name" value="" onCommit={(text) => (text ? onCommit([...names, { text }]) : [])} />
    </fieldset>
  );
}

type DetailsProps = Pick<PanelProps, 'tree' | 'person' | 'showPrivate' | 'addPhoto'> & { store: Store };

function Details({ tree, person, showPrivate, store, addPhoto }: DetailsProps) {
  const set = (changes: Changes<Person>) => store(updatePerson(tree, person.id, changes));
  const guarded = (field: PrivateField, label: string, children: ComponentChildren) => {
    const locked = isPrivate(person, field);
    const yearShown = field === 'birth' || field === 'death';
    return (
      <div class="guarded">
        {locked && !showPrivate ? (
          <p class="muted">{label}: private{yearShown && ', only the year is shown'}</p>
        ) : (
          <div class="guarded-fields">{children}</div>
        )}
        {(showPrivate || !locked) && (
          <LockButton what={label.toLowerCase()} locked={locked} onToggle={() => set(privacyChange(person, field, !locked))} />
        )}
      </div>
    );
  };
  const optional = (field: 'givenName' | 'familyName' | 'birthName' | 'nickname' | 'notes', label: string) =>
    guarded(
      field,
      label,
      <TextField label={label} value={person[field] ?? ''} multiline={field === 'notes'} onCommit={(text) => set({ [field]: text || undefined })} />,
    );
  return (
    <>
      <TextField label="Display name" value={person.displayName} onCommit={(displayName) => set({ displayName })} />
      {guarded('photo', 'Photo', <PhotoEditor person={person} tree={tree} store={store} addPhoto={addPhoto} />)}
      {guarded(
        'gender',
        'Gender',
        <SelectField label="Gender" value={person.gender ?? ''} options={GENDER_OPTIONS} onCommit={(gender) => set({ gender: gender || undefined })} />,
      )}
        <SelectField
          label="Status"
          value={person.lifeStatus}
          options={LIFE_STATUS_OPTIONS}
          onCommit={(lifeStatus) => {
            if (person.death && lifeStatus !== 'deceased' && !confirm('This also removes the death details. Continue?')) {
              return ['The death details were kept.'];
            }
            return set({ lifeStatus });
          }}
        />
      {guarded('birth', 'Birth', <EventFields label="Birth" event={person.birth} onCommit={(birth) => set({ birth })} />)}
      {person.lifeStatus === 'deceased' &&
        guarded('death', 'Death', <EventFields label="Death" event={person.death} onCommit={(death) => set({ death })} />)}
      <details>
        <summary>More names</summary>
        {optional('givenName', 'Given name')}
        {optional('familyName', 'Family name')}
        {optional('birthName', 'Family name at birth')}
        {optional('nickname', 'Nickname')}
        {guarded(
          'alternativeNames',
          'Other names',
          <OtherNames names={person.alternativeNames ?? []} onCommit={(names) => set({ alternativeNames: names.length > 0 ? names : undefined })} />,
        )}
      </details>
      {optional('notes', 'Notes')}
    </>
  );
}

interface ConnectionsProps {
  tree: FamilyTree;
  showPrivate: boolean;
  person: Person;
  store: Store;
  onFocus: (personId: string) => void;
}

function Connections({ tree, person, showPrivate, store, onFocus }: ConnectionsProps) {
  const index = indexTree(tree);
  const nameOf = (id: string) => index.people.get(id)?.displayName ?? '';
  const personButton = (id: string) => (
    <button type="button" class="link" onClick={() => onFocus(id)}>{nameOf(id)}</button>
  );
  const hiddenRow = (id: string, relativeId: string) => (
    <li key={id}>
      {personButton(relativeId)}
      <span class="muted">Private</span>
    </li>
  );
  const linkRow = (link: ParentLink, relativeId: string) => link.private && !showPrivate ? hiddenRow(link.id, relativeId) : (
    <li key={link.id}>
      {personButton(relativeId)}
      <SelectField label={`Link to ${nameOf(relativeId)}`} hideLabel value={link.type} options={PARENT_TYPE_OPTIONS} onCommit={(type) => store(updateParentLink(tree, link.id, { type }))} />
      <LockButton what={`the link to ${nameOf(relativeId)}`} locked={link.private ?? false} onToggle={() => store(updateParentLink(tree, link.id, { private: link.private ? undefined : true }))} />
      <button type="button" aria-label={`Unlink ${nameOf(relativeId)}`} title="Remove this link, but keep the person" onClick={() => store(removeParentLink(tree, link.id))}>×</button>
    </li>
  );
  const partnershipRow = (partnership: Partnership) => {
    const id = otherPartner(partnership, person.id);
    if (partnership.private && !showPrivate) return hiddenRow(partnership.id, id);
    const { start, end } = partnership;
    // Older data may hold a type that is no longer offered, which must still show correctly.
    const types = PARTNERSHIP_TYPE_OPTIONS.some(([type]) => type === partnership.type)
      ? PARTNERSHIP_TYPE_OPTIONS
      : [...PARTNERSHIP_TYPE_OPTIONS, [partnership.type, 'Civil union'] as const];
    const set = (changes: Changes<Partnership>) => store(updatePartnership(tree, partnership.id, changes));
    return (
      <li key={partnership.id}>
        {personButton(id)}
        <SelectField label={`Partnership with ${nameOf(id)}`} hideLabel value={partnership.type} options={types} onCommit={(type) => set({ type })} />
        <LockButton what={`the partnership with ${nameOf(id)}`} locked={partnership.private ?? false} onToggle={() => set({ private: partnership.private ? undefined : true })} />
        <button type="button" aria-label={`Remove partnership with ${nameOf(id)}`} title="Remove this partnership, but keep the person" onClick={() => store(removePartnership(tree, partnership.id))}>×</button>
        <details>
          <summary>Dates and ending</summary>
          <EventFields label="Start" event={start} onCommit={(event) => set({ start: event })} />
          <SelectField
            label="Ended by"
            value={end?.reason ?? ''}
            options={END_REASON_OPTIONS}
            onCommit={(reason) => set({ end: reason ? { ...end, reason } : undefined })}
          />
          {end && <DateField label="End date" value={end.date} onCommit={(date) => set({ end: { reason: end.reason, ...(date && { date }) } })} />}
        </details>
      </li>
    );
  };

  const parents = index.parentLinksOf(person.id);
  const partnerships = index.partnershipsOf(person.id);
  const children = index.childLinksOf(person.id);
  return (
    <div class="connections">
      {parents.length > 0 && <><h3>Parents</h3><ul>{parents.map((link) => linkRow(link, link.parentId))}</ul></>}
      {partnerships.length > 0 && <><h3>Partners</h3><ul>{partnerships.map(partnershipRow)}</ul></>}
      {children.length > 0 && <><h3>Children</h3><ul>{children.map((link) => linkRow(link, link.childId))}</ul></>}
    </div>
  );
}

function RelationshipFinder({ tree, person, onFocus }: Pick<PanelProps, 'tree' | 'person' | 'onFocus'>) {
  const [otherId, setOtherId] = useState<string>();
  const nameOf = (id: string) => tree.people.find((candidate) => candidate.id === id)?.displayName ?? '';
  const other = tree.people.find(({ id }) => id === otherId);
  const found = other ? findRelationships(tree, person.id, other.id) : [];
  return (
    <details>
      <summary>How are they related?</summary>
      <PersonPicker tree={tree} label={`Compare ${person.displayName} with`} showLabel excludeId={person.id} onPick={({ id }) => setOtherId(id)} />
      {other && found.length === 0 && <p>{person.displayName} and {other.displayName} are not connected.</p>}
      {other && found.length > 0 && (
        <ol class="relations">
          {found.map(({ label, path }) => (
            <li key={label}>
              {other.displayName} is {person.displayName}'s <strong>{label}</strong>
              <p class="route">
                {person.displayName}
                {path.steps.map((step) => (
                  <span key={step.personId}>
                    {' '}<small>{step.link}</small>{' '}
                    <button type="button" class="link" onClick={() => onFocus(step.personId)}>{nameOf(step.personId)}</button>
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

export function PersonPanel({ tree, visibleTree, showPrivate, person, apply, onClose, onFocus, addPhoto, loadPhoto }: PanelProps) {
  const visiblePerson = visibleTree.people.find(({ id }) => id === person.id) ?? person;
  const [adding, setAdding] = useState<RelativeChoice>();
  const store: Store = (next) => apply(next).map((issue) => issue.message);
  const subjects = new Set([
    person.id,
    ...tree.parentLinks.filter((link) => link.childId === person.id || link.parentId === person.id).map(({ id }) => id),
    ...tree.partnerships.filter(({ partnerIds }) => partnerIds.includes(person.id)).map(({ id }) => id),
  ]);
  const issues = validateTree(tree).filter((issue) => issue.subjectIds.some((id) => subjects.has(id)));

  return (
    <aside class="panel" aria-label={`Details of ${person.displayName}`}>
      <header class="person-header">
        <Avatar person={visiblePerson} loadPhoto={loadPhoto} large />
        <div>
          <h2>{person.displayName}</h2>
          <p class="muted">{formatLifespan(visiblePerson)}</p>
        </div>
        <button type="button" class="icon close-details" title="Close details" aria-label="Close details" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {issues.length > 0 && (
        <div class="notice">
          <strong>Worth checking</strong>
          <ul>{issues.map((issue) => <li key={issue.code + issue.subjectIds.join()}>{issue.message}</li>)}</ul>
        </div>
      )}
      {adding ? (
        <AddRelative key={adding.label} tree={tree} anchor={person} choice={adding} showPrivate={showPrivate} apply={apply} onClose={() => setAdding(undefined)} />
      ) : (
        <section class="add" aria-label="Add a relative">
          <h3>Add a relative</h3>
          <div class="add-grid">
            {RELATIVE_CHOICES.map((choice) => (
              <button key={choice.label} type="button" onClick={() => setAdding(choice)}>{choice.label}</button>
            ))}
          </div>
        </section>
      )}
      <Connections tree={tree} person={person} showPrivate={showPrivate} store={store} onFocus={onFocus} />
      <RelationshipFinder tree={visibleTree} person={person} onFocus={onFocus} />
      <h3>Details</h3>
      <Details tree={tree} person={person} showPrivate={showPrivate} store={store} addPhoto={addPhoto} />
      <footer class="row">
        <button type="button" disabled={tree.startPersonId === person.id} onClick={() => store({ ...tree, startPersonId: person.id })}>
          {tree.startPersonId === person.id ? 'Shown when the app opens' : 'Show when the app opens'}
        </button>
        <button type="button" class="danger" onClick={() => confirm(`Delete ${person.displayName} and all their links? You can undo this.`) && store(removePerson(tree, person.id))}>
          Delete person
        </button>
      </footer>
    </aside>
  );
}
