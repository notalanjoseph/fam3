import type { Session } from '../storage/session.ts';
import { Dropdown } from './dropdown.tsx';
import { THEMES } from './theme.ts';
import type { Theme } from './theme.ts';
import { TreeChooser } from './tree-menu.tsx';

const MAX_GENERATIONS = 6;

/** How many generations to show above and below the open person. */
export interface Generations {
  up: number;
  down: number;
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

function Gear() {
  return (
    <svg class="gear" viewBox="-12 -12 24 24" width="22" height="22" aria-hidden="true">
      <circle r="5.6" fill="none" stroke="currentColor" stroke-width="3.6" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
        <path key={angle} d="M-2.3 -6.6L-1.6 -10.6H1.6L2.3 -6.6Z" transform={`rotate(${angle})`} fill="currentColor" />
      ))}
    </svg>
  );
}

export interface SettingsMenuProps {
  session: Session;
  /** Absent in the full tree, which always shows every generation. */
  generations: Generations | undefined;
  onGenerations: (generations: Generations) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  showPrivate: boolean;
  onShowPrivate: (show: boolean) => void;
}

export function SettingsMenu({ session, generations, onGenerations, theme, onTheme, showPrivate, onShowPrivate }: SettingsMenuProps) {
  const disconnect = () => {
    const { unsaved, trees } = session.state;
    const warning = unsaved || trees.some((path) => session.hasDraft(path)) ? 'Unsaved changes in every tree will be lost. ' : '';
    if (confirm(`${warning}Remove the token from this device? The data repo is not affected.`)) session.disconnect();
  };
  return (
    <Dropdown class="settings" title="Settings" button={<><Gear /><span class="visually-hidden">Settings</span></>}>
      {(close) => (
        <>
          <section>
            <h3>Family tree</h3>
            <TreeChooser session={session} onDone={close} />
          </section>
          {generations && (
            <section>
              <h3>Generations</h3>
              <div class="row">
                <Stepper label="Up" value={generations.up} onChange={(up) => onGenerations({ ...generations, up })} />
                <Stepper label="Down" value={generations.down} onChange={(down) => onGenerations({ ...generations, down })} />
              </div>
            </section>
          )}
          <section>
            <h3>Display</h3>
            <div class="setting">
              <span aria-hidden="true">Theme</span>
              <select aria-label="Theme" value={theme} onChange={(event) => onTheme(event.currentTarget.value as Theme)}>
                {THEMES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <label class="check">
              <input type="checkbox" checked={showPrivate} onChange={(event) => onShowPrivate(event.currentTarget.checked)} />
              Show private
            </label>
          </section>
          <button type="button" onClick={disconnect}>Disconnect</button>
        </>
      )}
    </Dropdown>
  );
}
