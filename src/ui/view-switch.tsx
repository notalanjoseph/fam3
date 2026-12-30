import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './icons.tsx';

interface ViewSwitchProps {
  isFullTree: boolean;
  /** The person that the full tree returns to. */
  name: string;
  onSwitch: () => void;
}

/** Each view draws its own button, so the new one takes over the keyboard focus from the one just pressed. */
let wasPressed = false;

/** A button in the corner of the tree, for moving between one person and the full tree. */
export function ViewSwitch({ isFullTree, name, onSwitch }: ViewSwitchProps) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (wasPressed) button.current?.focus({ preventScroll: true });
    wasPressed = false;
  }, []);
  const label = isFullTree ? `Back to ${name}` : 'Show the full tree';
  return (
    <button
      type="button"
      class="icon view-switch"
      title={label}
      aria-label={label}
      ref={button}
      onClick={() => {
        wasPressed = true;
        onSwitch();
      }}
    >
      <Icon name={isFullTree ? 'shrink' : 'expand'} />
    </button>
  );
}
