import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

interface DropdownProps {
  class: string;
  /** Explains the button, and names it when it only shows a picture. */
  title: string;
  button: ComponentChildren;
  children: (close: () => void) => ComponentChildren;
}

/** A button that opens a box below it. Clicking elsewhere or pressing Escape closes the box. */
export function Dropdown({ class: name, title, button, children }: DropdownProps) {
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => {
    if (menu.current) menu.current.open = false;
  };

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    addEventListener('pointerdown', onPointerDown);
    return () => removeEventListener('pointerdown', onPointerDown);
  }, []);

  return (
    <details
      class={`dropdown ${name}`}
      ref={menu}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menu.current?.open) return;
        close();
        menu.current.querySelector('summary')?.focus();
      }}
    >
      <summary title={title}>{button}</summary>
      <div class="box">{children(close)}</div>
    </details>
  );
}
