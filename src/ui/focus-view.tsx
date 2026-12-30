import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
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
  const people = useMemo(() => new Map(tree.people.map((person) => [person.id, person])), [tree]);
  const layout = useMemo(() => layoutFocus(indexTree(tree), focusId, up, down, size), [tree, focusId, up, down, size]);
  const relations = useMemo(() => {
    const ids = new Set(layout.cards.map((card) => card.personId));
    ids.delete(focusId);
    return new Map([...ids].map((id) => [id, findRelationships(tree, focusId, id)[0]?.label ?? '']));
  }, [layout]);

  const focusCard = layout.cards.find((card) => card.isFocus);
  useEffect(() => {
    const view = scroller.current;
    if (!view || !focusCard) return;
    view.scrollLeft = focusCard.x + size.width / 2 - view.clientWidth / 2;
    view.scrollTop = focusCard.y + size.height / 2 - view.clientHeight / 2;
  }, [focusId, focusCard?.x, focusCard?.y, size]);

  return (
    <section class="tree" aria-label="Family tree">
      <Surroundings theme={theme} />
      <div class="tree-scroll" ref={scroller}>
        <div class="canvas" style={{ width: `${layout.width}px`, height: `${layout.height}px` }}>
          <TreeLines lines={layout.lines} width={layout.width} height={layout.height} theme={theme} />
          {layout.cards.map((card) => {
            const person = people.get(card.personId)!;
            return (
              <button
                key={card.key}
                type="button"
                class={`card ${card.isFocus ? 'card-focus' : ''} ${person.lifeStatus === 'deceased' ? 'card-deceased' : ''} branch-${branches.of(card.personId)}`}
                style={{ left: `${card.x}px`, top: `${card.y}px`, width: `${size.width}px`, height: `${size.height}px` }}
                aria-current={card.isFocus ? 'true' : undefined}
                title={card.repeated ? `${person.displayName} appears more than once here` : person.displayName}
                onClick={() => onFocus(card.personId)}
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
