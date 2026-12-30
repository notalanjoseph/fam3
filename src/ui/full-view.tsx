import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { layoutFull } from '../layout/full-layout.ts';
import { describePerson } from '../model/display.ts';
import type { Branches } from '../model/branches.ts';
import { indexTree } from '../model/tree-index.ts';
import type { FamilyTree } from '../model/types.ts';
import { Avatar } from './avatar.tsx';
import type { LoadPhoto } from './avatar.tsx';
import { CARD_SIZES, nameClass } from './theme.ts';
import type { Theme } from './theme.ts';
import { Surroundings, TreeLines } from './tree-lines.tsx';

const MIN_SCALE = 0.1;
const MAX_SCALE = 2;
const SMALLEST_READABLE_SCALE = 0.5;
/** How many pixels of scrolling change the scale by a factor of e. Pinching sends much smaller amounts than a wheel. */
const WHEEL_PIXELS = 500;
const PINCH_PIXELS = 300;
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
  /** The button in the corner that returns to one person. */
  viewSwitch: ComponentChildren;
}

/** A point of the drawing to hold still on screen while the scale changes. */
interface Anchor {
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}

export function FullView({ tree, focusId, collapsed, onCollapse, onOpen, loadPhoto, theme, branches, viewSwitch }: FullViewProps) {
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

  const heldToggle = useRef<{ key: string; screenX: number; screenY: number } | undefined>(undefined);
  const holdToggle = (key: string) => {
    const toggle = layout.toggles.find((candidate) => candidate.key === key);
    const view = scroller.current;
    if (!toggle || !view) return;
    heldToggle.current = {
      key,
      screenX: toggle.x * scale - view.scrollLeft,
      screenY: toggle.y * scale - view.scrollTop,
    };
  };

  /** The scale at which everyone fits on screen. The wheel listeners outlive a layout, so they read the latest one here. */
  const layoutNow = useRef(layout);
  layoutNow.current = layout;
  const fitScale = () => {
    const view = scroller.current;
    const { width, height } = layoutNow.current;
    if (!view || width === 0) return 1;
    // The space at the bottom is for the button in the corner.
    const space = parseFloat(getComputedStyle(view).paddingBottom);
    return Math.min(1, view.clientWidth / width, (view.clientHeight - space) / height);
  };

  const zoomTo = (next: number, atX: number, atY: number) => {
    const view = scroller.current;
    if (!view) return;
    const limited = Math.min(MAX_SCALE, Math.max(MIN_SCALE, fitScale(), next));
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

  useLayoutEffect(() => {
    const view = scroller.current;
    if (view && anchor.current) {
      const { x, y, screenX, screenY } = anchor.current;
      view.scrollLeft = x * scale - screenX;
      view.scrollTop = y * scale - screenY;
    }
    anchor.current = undefined;
  }, [scale]);

  // Collapsing a branch moves everything, so keep the button that was clicked in the same place.
  useLayoutEffect(() => {
    const view = scroller.current;
    const held = heldToggle.current;
    heldToggle.current = undefined;
    const toggle = held && layout.toggles.find((candidate) => candidate.key === held.key);
    if (!view || !held || !toggle) return;
    view.scrollLeft = toggle.x * scale - held.screenX;
    view.scrollTop = toggle.y * scale - held.screenY;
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

    // As on a map, the wheel zooms and dragging moves. Sideways scrolling still scrolls.
    const onWheel = (event: WheelEvent) => {
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      // Trackpad pinches arrive as wheel events with the control key set.
      const reach = event.ctrlKey ? PINCH_PIXELS : WHEEL_PIXELS;
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 30;
      zoomTo(scaleNow.current * Math.exp(-pixels / reach), ...place(event.clientX, event.clientY));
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

  const toggleFamily = (key: string) => {
    holdToggle(key);
    const next = new Set(collapsed);
    if (!next.delete(key)) next.add(key);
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
                    title={describePerson(person)}
                    onClick={() => onOpen(card.personId)}
                  >
                    <Avatar person={person} loadPhoto={loadPhoto} />
                    <span class="card-text">
                      <strong class={nameClass(displayName)}>{displayName}</strong>
                    </span>
                  </button>
                </div>
              );
            })}
            {layout.toggles.map(({ key, parentIds, x, y, isCollapsed, hiddenCount }) => (
              <button
                key={key}
                type="button"
                class="collapse"
                style={{ left: `${x}px`, top: `${y}px` }}
                aria-expanded={!isCollapsed}
                aria-label={`Descendants of ${parentIds.map((id) => people.get(id)!.displayName).join(' and ')}`}
                title={isCollapsed ? 'Show descendants' : 'Hide descendants'}
                onClick={() => toggleFamily(key)}
              >
                {isCollapsed ? `+${hiddenCount}` : '−'}
              </button>
            ))}
          </div>
        </div>
      </div>
      {collapsed.size > 0 && (
        <div class="tree-tools">
          <button type="button" onClick={() => onCollapse(new Set())}>Show everyone</button>
        </div>
      )}
      {viewSwitch}
    </section>
  );
}
