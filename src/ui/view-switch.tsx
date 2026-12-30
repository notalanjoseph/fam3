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

/** Closes the details of a person to show the full tree, or returns from the full tree to that person. */
export function ViewSwitch({ isFullTree, name, onSwitch }: ViewSwitchProps) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (wasPressed) button.current?.focus({ preventScroll: true });
    wasPressed = false;
  }, []);
  const label = isFullTree ? `Back to ${name}` : 'Close details';
  return (
    <button
      type="button"
      class={isFullTree ? 'icon view-switch' : 'icon close-details'}
      title={label}
      aria-label={label}
      ref={button}
      onClick={() => {
        wasPressed = true;
        onSwitch();
      }}
    >
      <Icon name={isFullTree ? 'shrink' : 'close'} />
    </button>
  );
}
