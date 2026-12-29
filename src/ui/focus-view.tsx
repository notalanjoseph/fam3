import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CARD_HEIGHT, CARD_WIDTH, layoutFocus } from '../layout/focus-layout.ts';
import type { LineStyle } from '../layout/focus-layout.ts';
import { formatLifespan } from '../model/display.ts';
import { indexTree } from '../model/tree-index.ts';
import type { FamilyTree } from '../model/types.ts';
import { Avatar } from './avatar.tsx';
import type { LoadPhoto } from './avatar.tsx';
import { findRelationships } from '../relationships/finder.ts';

const MAX_GENERATIONS = 6;
const LEGEND: [LineStyle, string][] = [
  ['biological', 'Biological'],
  ['adoptive', 'Adoptive'],
  ['step', 'Step'],
  ['guardian', 'Guardian'],
  ['unknown', 'Not specified'],
  ['partner', 'Partners'],
  ['former', 'Former partners'],
];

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
}

export function FocusView({ tree, focusId, onFocus, loadPhoto }: FocusViewProps) {
  const [up, setUp] = useState(2);
  const [down, setDown] = useState(2);
  const scroller = useRef<HTMLDivElement>(null);
  const people = useMemo(() => new Map(tree.people.map((person) => [person.id, person])), [tree]);
  const layout = useMemo(() => layoutFocus(indexTree(tree), focusId, up, down), [tree, focusId, up, down]);
  const relations = useMemo(() => {
    const ids = new Set(layout.cards.map((card) => card.personId));
    ids.delete(focusId);
    return new Map([...ids].map((id) => [id, findRelationships(tree, focusId, id)[0]?.label ?? '']));
  }, [layout]);

  const focusCard = layout.cards.find((card) => card.isFocus);
  useEffect(() => {
    const view = scroller.current;
    if (!view || !focusCard) return;
    view.scrollLeft = focusCard.x + CARD_WIDTH / 2 - view.clientWidth / 2;
    view.scrollTop = focusCard.y + CARD_HEIGHT / 2 - view.clientHeight / 2;
  }, [focusId, focusCard?.x, focusCard?.y]);

  return (
    <section class="tree" aria-label="Family tree">
      <div class="tree-scroll" ref={scroller}>
        <div class="canvas" style={{ width: `${layout.width}px`, height: `${layout.height}px` }}>
          <svg width={layout.width} height={layout.height} aria-hidden="true">
            {layout.lines.map((line) => (
              <polyline key={line.key} class={`line line-${line.style}`} points={line.points.map((point) => point.join(',')).join(' ')} />
            ))}
          </svg>
          {layout.cards.map((card) => {
            const person = people.get(card.personId)!;
            return (
              <button
                key={card.key}
                type="button"
                class={`card ${card.isFocus ? 'card-focus' : ''} ${person.lifeStatus === 'deceased' ? 'card-deceased' : ''}`}
                style={{ left: `${card.x}px`, top: `${card.y}px`, width: `${CARD_WIDTH}px`, height: `${CARD_HEIGHT}px` }}
                aria-current={card.isFocus ? 'true' : undefined}
                title={card.repeated ? `${person.displayName} appears more than once here` : person.displayName}
                onClick={() => onFocus(card.personId)}
              >
                <Avatar person={person} loadPhoto={loadPhoto} />
                <span class="card-text">
                  <strong>{person.displayName}{card.repeated && ' ⧉'}</strong>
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
        <details class="legend">
          <summary>Key</summary>
          <ul>
            {LEGEND.map(([style, text]) => (
              <li key={style}>
                <svg width="36" height="8" aria-hidden="true"><line class={`line line-${style}`} x1="0" y1="4" x2="36" y2="4" /></svg>
                {text}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}
