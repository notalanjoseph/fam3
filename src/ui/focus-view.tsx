import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { layoutFocus } from '../layout/focus-layout.ts';
import { formatLifespan } from '../model/display.ts';
import type { Branches } from '../model/branches.ts';
import { indexTree } from '../model/tree-index.ts';
import type { FamilyTree } from '../model/types.ts';
import { findRelationships } from '../relationships/finder.ts';
import { Avatar } from './avatar.tsx';
import type { LoadPhoto } from './avatar.tsx';
import { Legend } from './legend.tsx';
import { CARD_SIZES, LONG_NAME } from './theme.ts';
import type { Theme } from './theme.ts';
import { Surroundings, TreeLines } from './tree-lines.tsx';

const MAX_GENERATIONS = 6;
const GLIDE = { duration: 280, easing: 'ease-out' };

/** Keeps a position on screen, unless that leaves too little room for the relatives around the card. */
function keepInView(at: number, viewLength: number, cardLength: number, room: number): number {
  const furthest = viewLength - cardLength - room;
  return furthest < room ? (viewLength - cardLength) / 2 : Math.min(furthest, Math.max(room, at));
}

/** Puts the drawing at an exact place in the view. Margins make up for what scrolling cannot reach. */
function placeCanvas(view: HTMLElement, canvas: HTMLElement, left: number, top: number): void {
  canvas.style.margin = [
    Math.max(0, top),
    Math.max(0, view.clientWidth - Math.min(0, left) - canvas.offsetWidth - Math.max(0, left)),
    Math.max(0, view.clientHeight - Math.min(0, top) - canvas.offsetHeight - Math.max(0, top)),
    Math.max(0, left),
  ].map((margin) => `${margin}px`).join(' ');
  view.scrollLeft = Math.max(0, -left);
  view.scrollTop = Math.max(0, -top);
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <div class="stepper" role="group" aria-label={`${label} generations`}>
      <button type="button" aria-label={`Fewer generations ${label.toLowerCase()}`} disabled={value === 0} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span>{label} {value}</span>
      <button type="button" aria-label={`More generations ${label.toLowerCase()}`} disabled={value === MAX_GENERATIONS} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

interface FocusViewProps {
  tree: FamilyTree;
  focusId: string;
  onFocus: (personId: string) => void;
  loadPhoto: LoadPhoto;
  theme: Theme;
  branches: Branches;
}

export function FocusView({ tree, focusId, onFocus, loadPhoto, theme, branches }: FocusViewProps) {
  const size = CARD_SIZES[theme];
  const [up, setUp] = useState(2);
  const [down, setDown] = useState(2);
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const people = useMemo(() => new Map(tree.people.map((person) => [person.id, person])), [tree]);
  const layout = useMemo(() => layoutFocus(indexTree(tree), focusId, up, down, size), [tree, focusId, up, down, size]);
  const relations = useMemo(() => {
    const ids = new Set(layout.cards.map((card) => card.personId));
    ids.delete(focusId);
    return new Map([...ids].map((id) => [id, findRelationships(tree, focusId, id)[0]?.label ?? '']));
  }, [layout]);

  const focusCard = layout.cards.find((card) => card.isFocus);
  /** Where everyone was on screen when a card was clicked. */
  const before = useRef<Map<string, DOMRect> | undefined>(undefined);
  const cardElements = () => [...(scroller.current?.querySelectorAll<HTMLElement>('[data-person]') ?? [])];
  const openCard = (personId: string) => {
    before.current = new Map(cardElements().map((element) => [element.dataset['person']!, element.getBoundingClientRect()]));
    onFocus(personId);
  };

  // This runs before the browser draws, so the view never shows a halfway position.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view || !canvas.current || !focusCard) return;
    const old = before.current;
    before.current = undefined;
    const clicked = old?.get(focusId);
    if (old && clicked) {
      const frame = view.getBoundingClientRect();
      const x = keepInView(clicked.x - frame.x, view.clientWidth, size.width, size.width * 1.15);
      const y = keepInView(clicked.y - frame.y, view.clientHeight, size.height, size.height * 1.35);
      placeCanvas(view, canvas.current, x - focusCard.x, y - focusCard.y);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      for (const element of cardElements()) {
        const from = old.get(element.dataset['person']!);
        const to = element.getBoundingClientRect();
        if (from) element.animate([{ translate: `${from.x - to.x}px ${from.y - to.y}px` }, { translate: '0 0' }], GLIDE);
        else element.animate([{ opacity: 0 }, { opacity: 1 }], GLIDE);
      }
      view.querySelector('.canvas > svg')?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], GLIDE);
      return;
    }
    canvas.current.style.margin = '';
    view.scrollLeft = focusCard.x + size.width / 2 - view.clientWidth / 2;
    view.scrollTop = focusCard.y + size.height / 2 - view.clientHeight / 2;
  }, [focusId, focusCard?.x, focusCard?.y, size]);

  return (
    <section class="tree" aria-label="Family tree">
      <Surroundings theme={theme} />
      <div class="tree-scroll" ref={scroller}>
        <div class="canvas" ref={canvas} style={{ width: `${layout.width}px`, height: `${layout.height}px` }}>
          <TreeLines lines={layout.lines} width={layout.width} height={layout.height} theme={theme} />
          {layout.cards.map((card) => {
            const person = people.get(card.personId)!;
            return (
              <button
                key={card.repeated ? card.key : card.personId}
                data-person={card.repeated ? undefined : card.personId}
                type="button"
                class={`card ${card.isFocus ? 'card-focus' : ''} ${person.lifeStatus === 'deceased' ? 'card-deceased' : ''} branch-${branches.of(card.personId)}`}
                style={{ left: `${card.x}px`, top: `${card.y}px`, width: `${size.width}px`, height: `${size.height}px` }}
                aria-current={card.isFocus ? 'true' : undefined}
                title={card.repeated ? `${person.displayName} appears more than once here` : person.displayName}
                onClick={() => openCard(card.personId)}
              >
                <Avatar person={person} loadPhoto={loadPhoto} />
                <span class="card-text">
                  <strong class={person.displayName.length > LONG_NAME ? 'name-long' : undefined}>{person.displayName}{card.repeated && ' ⧉'}</strong>
                  <small>{formatLifespan(person)}</small>
                  {!card.isFocus && <em>{relations.get(card.personId)}</em>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div class="tree-tools">
        <Stepper label="Up" value={up} onChange={setUp} />
        <Stepper label="Down" value={down} onChange={setDown} />
        <Legend theme={theme} branches={branches} />
      </div>
    </section>
  );
}
