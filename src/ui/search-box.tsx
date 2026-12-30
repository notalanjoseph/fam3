import { useRef, useState } from 'preact/hooks';
import type { FamilyTree, Person } from '../model/types.ts';
import { Icon } from './icons.tsx';
import { PersonPicker } from './person-picker.tsx';

/**
 * A box for finding a person.
 * In the full tree on a phone, the styles shrink it to a magnifier button that opens it.
 */
export function SearchBox({ tree, onPick }: { tree: FamilyTree; onPick: (person: Person) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  /** Starting the picker afresh forgets what was typed. */
  const [closings, setClosings] = useState(0);
  const open = () => {
    // Phones only show the keyboard when the box takes the cursor during the tap, before the next drawing.
    box.current?.classList.add('search-open');
    box.current?.querySelector('input')?.focus();
    setIsOpen(true);
  };
  const close = () => {
    box.current?.classList.remove('search-open');
    setIsOpen(false);
    // Where the box is always open, the button is hidden and the cursor stays in the box.
    box.current?.querySelector('button')?.focus();
  };

  return (
    <div class={isOpen ? 'search search-open' : 'search'} role="search" ref={box}>
      <button type="button" class="icon" title="Find a person" aria-label="Find a person" onClick={open}>
        <Icon name="search" />
      </button>
      <PersonPicker
        key={closings}
        tree={tree}
        label="Find a person"
        onCancel={close}
        onPick={(person) => {
          setIsOpen(false);
          onPick(person);
        }}
      />
      <button
        type="button"
        class="icon"
        title="Close search"
        aria-label="Close search"
        onClick={() => {
          setClosings(closings + 1);
          close();
        }}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
