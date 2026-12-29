import { useId, useState } from 'preact/hooks';
import { formatLifespan, searchPeople } from '../model/display.ts';
import type { FamilyTree, Person } from '../model/types.ts';

interface PersonPickerProps {
  tree: FamilyTree;
  label: string;
  /** Shows the label above the box, rather than only as a hint inside it. */
  showLabel?: boolean;
  excludeId?: string;
  onPick: (person: Person) => void;
}

/** A search box whose results are chosen with a click, or Enter for the first one. */
export function PersonPicker({ tree, label, showLabel = false, excludeId, onPick }: PersonPickerProps) {
  const id = useId();
  const [query, setQuery] = useState('');
  const results = searchPeople(tree, query, 9)
    .filter((person) => person.id !== excludeId)
    .slice(0, 8);
  const pick = (person: Person) => {
    setQuery('');
    onPick(person);
  };

  return (
    <div class={showLabel ? 'picker field' : 'picker'}>
      <label for={id} class={showLabel ? '' : 'visually-hidden'}>
        {label}
      </label>
      <input
        id={id}
        type="search"
        autocomplete="off"
        placeholder={showLabel ? 'Start typing a name' : label}
        value={query}
        onInput={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setQuery('');
          if (event.key !== 'Enter') return;
          event.preventDefault();
          if (results[0]) pick(results[0]);
        }}
      />
      {query.trim() !== '' && (
        <ul class="results">
          {results.map((person) => (
            <li key={person.id}>
              <button type="button" onClick={() => pick(person)}>
                <strong>{person.displayName}</strong> <small>{formatLifespan(person)}</small>
              </button>
            </li>
          ))}
          {results.length === 0 && <li class="muted">Nobody found</li>}
        </ul>
      )}
    </div>
  );
}
