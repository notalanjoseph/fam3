import { useEffect, useRef, useState } from 'preact/hooks';
import type { Person } from '../model/types.ts';

export type LoadPhoto = (path: string) => Promise<string | undefined>;

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return [words[0], words.length > 1 ? words.at(-1) : '']
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toUpperCase();
}

/** The person's photo, or their initials when there is none or it cannot be loaded. */
export function Avatar({ person, loadPhoto, large }: { person: Person; loadPhoto: LoadPhoto; large?: boolean }) {
  const [url, setUrl] = useState<string>();
  const { photo } = person;
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setUrl(undefined);
    if (photo === undefined) return;
    let current = true;
    // A large tree has many photos, so each is fetched only when it comes into view.
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void loadPhoto(photo).then((loaded) => {
        if (current) setUrl(loaded);
      });
    });
    observer.observe(element.current!);
    return () => {
      current = false;
      observer.disconnect();
    };
  }, [photo]);
  return (
    <span ref={element} class={large ? 'avatar avatar-large' : 'avatar'} aria-hidden="true">
      {url ? <img src={url} alt="" /> : initials(person.displayName)}
    </span>
  );
}
