import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { layoutFull } from '../layout/full-layout.ts';
import { formatLifespan } from '../model/display.ts';
import type { Branches } from '../model/branches.ts';
import { indexTree } from '../model/tree-index.ts';
import type { FamilyTree } from '../model/types.ts';
import { Avatar } from './avatar.tsx';
import type { LoadPhoto } from './avatar.tsx';
import { Legend } from './legend.tsx';
import { CARD_SIZES, LONG_NAME } from './theme.ts';
import type { Theme } from './theme.ts';
import { Surroundings, TreeLines } from './tree-lines.tsx';

const MIN_SCALE = 0.1;
const MAX_SCALE = 2;
const SMALLEST_READABLE_SCALE = 0.5;
const STEP = 1.25;
/** Below this scale, fine ornament is too small to see and only slows the drawing. */
const DETAIL_SCALE = 0.45;
/** Moving the mouse further than this while pressed is a drag, not a click. */
const DRAG_THRESHOLD = 5;

interface FullViewProps {
  tree: FamilyTree;
  focusId: string;
  collapsed: ReadonlySet<string>;
  onCollapse: (collapsed: ReadonlySet<string>) => void;
  onOpen: (personId: string) => void;
  loadPhoto: LoadPhoto;
  theme: Theme;
  branches: Branches;
}

/** A point of the drawing to hold still on screen while the scale changes. */
interface Anchor {
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

export function FullView({ tree, focusId, collapsed, onCollapse, onOpen, loadPhoto, theme, branches }: FullViewProps) {
  const size = CARD_SIZES[theme];
  const scroller = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const scaleNow = useRef(1);
  const anchor = useRef<Anchor | undefined>(undefined);
  const people = useMemo(() => new Map(tree.people.map((person) => [person.id, person])), [tree]);
  const layout = useMemo(
    () => layoutFull(indexTree(tree), tree.startPersonId, collapsed, size),
    [tree, collapsed, size],
  );

  const isDetailed = scale >= DETAIL_SCALE;

  const heldPerson = useRef<{ personId: string; screenX: number; screenY: number } | undefined>(undefined);
  const holdPerson = (personId: string) => {
    const card = layout.cards.find((candidate) => candidate.personId === personId);
    const view = scroller.current;
    if (!card || !view) return;
    const x = card.x + size.width / 2;
    const y = card.y + size.height / 2;
    heldPerson.current = {
      personId,
      screenX: x * scale - view.scrollLeft,
      screenY: y * scale - view.scrollTop,
    };
  };

  const zoomTo = (next: number, screenX?: number, screenY?: number) => {
    const view = scroller.current;
    if (!view) return;
    const limited = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    const atX = screenX ?? view.clientWidth / 2;
    const atY = screenY ?? view.clientHeight / 2;
    // Several zoom events can arrive before the next drawing, so they share one anchor.
    anchor.current ??= {
      x: (view.scrollLeft + atX) / scaleNow.current,
      y: (view.scrollTop + atY) / scaleNow.current,
      screenX: atX,
      screenY: atY,
    };
    scaleNow.current = limited;
    setScale(limited);
  };
  const fitScale = () => {
    const view = scroller.current;
    if (!view || layout.width === 0) return 1;
    return Math.min(1, view.clientWidth / layout.width, view.clientHeight / layout.height);
  };

  useLayoutEffect(() => {
    const view = scroller.current;
    if (view && anchor.current) {
      const { x, y, screenX, screenY } = anchor.current;
      view.scrollLeft = x * scale - screenX;
      view.scrollTop = y * scale - screenY;
    }
    anchor.current = undefined;
  }, [scale]);

  // Collapsing a branch moves everything, so keep the person who was clicked in the same place.
  useLayoutEffect(() => {
    const view = scroller.current;
    const held = heldPerson.current;
    heldPerson.current = undefined;
    const card = held && layout.cards.find((candidate) => candidate.personId === held.personId);
    if (!view || !held || !card) return;
    view.scrollLeft = (card.x + size.width / 2) * scale - held.screenX;
    view.scrollTop = (card.y + size.height / 2) * scale - held.screenY;
  }, [layout]);

  // Open at a readable size, centred on the person last looked at.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const card = layout.cards.find(({ personId }) => personId === focusId);
    const next = Math.max(SMALLEST_READABLE_SCALE, fitScale());
    anchor.current = {
      x: card ? card.x + size.width / 2 : layout.width / 2,
      y: card ? card.y + size.height / 2 : layout.height / 2,
      screenX: view.clientWidth / 2,
      screenY: view.clientHeight / 2,
    };
    scaleNow.current = next;
    if (next === scale) {
      view.scrollLeft = anchor.current.x * next - anchor.current.screenX;
      view.scrollTop = anchor.current.y * next - anchor.current.screenY;
      anchor.current = undefined;
    } else setScale(next);
  }, []);

  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const place = (clientX: number, clientY: number) => {
      const box = view.getBoundingClientRect();
      return [clientX - box.left, clientY - box.top] as const;
    };

    // Trackpad pinches arrive as wheel events with the control key set.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 30;
      zoomTo(scaleNow.current * Math.exp(-pixels / 300), ...place(event.clientX, event.clientY));
    };

    let pinch: { distance: number; scale: number } | undefined;
    const distance = ([a, b]: [Touch, Touch]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const onTouchMove = (event: TouchEvent) => {
      const [a, b] = event.touches;
      if (!a || !b) return;
      event.preventDefault();
      pinch ??= { distance: distance([a, b]), scale: scaleNow.current };
      zoomTo(
        (pinch.scale * distance([a, b])) / pinch.distance,
        ...place((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
      );
    };
    const onTouchEnd = () => {
      pinch = undefined;
    };

    // Touch already scrolls by itself, so dragging is only added for the mouse.
    let drag: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop, moved: false };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag) return;
      const [x, y] = [event.clientX - drag.x, event.clientY - drag.y];
      if (Math.hypot(x, y) > DRAG_THRESHOLD) drag.moved = true;
      if (!drag.moved) return;
      view.scrollLeft = drag.left - x;
      view.scrollTop = drag.top - y;
    };
    const stopClick = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const onPointerUp = () => {
      if (drag?.moved) {
        view.addEventListener('click', stopClick, { capture: true, once: true });
        setTimeout(() => view.removeEventListener('click', stopClick, { capture: true }));
      }
      drag = undefined;
    };

    view.addEventListener('wheel', onWheel, { passive: false });
    view.addEventListener('touchmove', onTouchMove, { passive: false });
    view.addEventListener('touchend', onTouchEnd);
    view.addEventListener('pointerdown', onPointerDown);
    addEventListener('pointermove', onPointerMove);
    addEventListener('pointerup', onPointerUp);
    return () => {
      view.removeEventListener('wheel', onWheel);
      view.removeEventListener('touchmove', onTouchMove);
      view.removeEventListener('touchend', onTouchEnd);
      view.removeEventListener('pointerdown', onPointerDown);
      removeEventListener('pointermove', onPointerMove);
      removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const toggle = (personId: string) => {
    holdPerson(personId);
    const next = new Set(collapsed);
    if (!next.delete(personId)) next.add(personId);
    onCollapse(next);
  };

  return (
    <section class="tree" aria-label="Full family tree">
      <Surroundings theme={theme} />
      <div class="tree-scroll tree-full" ref={scroller}>
        <div class={isDetailed ? 'canvas' : 'canvas canvas-distant'} style={{ width: `${layout.width * scale}px`, height: `${layout.height * scale}px` }}>
          <div class="scaled" style={{ width: `${layout.width}px`, height: `${layout.height}px`, transform: `scale(${scale})` }}>
            <TreeLines lines={layout.lines} width={layout.width} height={layout.height} theme={theme} detailed={isDetailed} />
            {layout.cards.map((card) => {
              const person = people.get(card.personId)!;
              const { displayName } = person;
              return (
                <div key={card.personId} class="card-place" style={{ left: `${card.x}px`, top: `${card.y}px` }}>
                  <button
                    type="button"
                    class={`card ${card.personId === focusId ? 'card-focus' : ''} ${person.lifeStatus === 'deceased' ? 'card-deceased' : ''} branch-${branches.of(card.personId)}`}
                    style={{ width: `${size.width}px`, height: `${size.height}px` }}
                    title={displayName}
                    onClick={() => onOpen(card.personId)}
                  >
                    <Avatar person={person} loadPhoto={loadPhoto} />
                    <span class="card-text">
                      <strong class={displayName.length > LONG_NAME ? 'name-long' : undefined}>{displayName}</strong>
                      <small>{formatLifespan(person)}</small>
                    </span>
                  </button>
                  {card.hasChildren && (
                    <button
                      type="button"
                      class="collapse"
                      aria-expanded={!card.isCollapsed}
                      aria-label={`Descendants of ${displayName}`}
                      title={card.isCollapsed ? 'Show descendants' : 'Hide descendants'}
                      onClick={() => toggle(card.personId)}
                    >
                      {card.isCollapsed ? `+${card.hiddenCount}` : '−'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div class="tree-tools">
        <div class="stepper" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" disabled={scale <= MIN_SCALE} onClick={() => zoomTo(scale / STEP)}>−</button>
          <span>{Math.round(scale * 100)}%</span>
          <button type="button" aria-label="Zoom in" disabled={scale >= MAX_SCALE} onClick={() => zoomTo(scale * STEP)}>+</button>
          <button type="button" onClick={() => zoomTo(fitScale())}>Fit</button>
        </div>
        {collapsed.size > 0 && <button type="button" onClick={() => onCollapse(new Set())}>Show everyone</button>}
        <Legend theme={theme} branches={branches} />
      </div>
    </section>
  );
}
