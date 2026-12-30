import { useEffect, useState } from 'preact/hooks';

/** Long enough for the tree to grow and be seen. */
const GROWN_AFTER = 1600;
/** On a slow connection, the picture is not worth waiting for any longer than this. */
const LONGEST_WAIT = 4000;

/** A tree that grows while the family loads. `onGrown` is called once it has been seen. */
export function Loading({ onGrown }: { onGrown: () => void }) {
  const [isDrawn, setIsDrawn] = useState(false);
  useEffect(() => {
    const timer = setTimeout(onGrown, isDrawn ? GROWN_AFTER : LONGEST_WAIT);
    return () => clearTimeout(timer);
  }, [isDrawn]);
  return (
    <main class="loading">
      <img
        class={isDrawn ? 'growing' : undefined}
        src="loading-tree.svg"
        alt=""
        width="760"
        height="750"
        onLoad={() => setIsDrawn(true)}
        onError={onGrown}
      />
      <p role="status">Loading…</p>
    </main>
  );
}
