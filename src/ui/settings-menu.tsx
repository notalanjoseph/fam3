import type { Session } from '../storage/session.ts';
import { Dropdown } from './dropdown.tsx';
import { Gear, Icon } from './icons.tsx';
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
          <TreeChooser session={session} onDone={close} />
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
            <div class="setting">
              <label class="check">
                <input type="checkbox" checked={showPrivate} onChange={(event) => onShowPrivate(event.currentTarget.checked)} />
                Show private
              </label>
              <button type="button" class="icon" title="Disconnect this device" aria-label="Disconnect" onClick={disconnect}>
                <Icon name="leave" />
              </button>
            </div>
          </section>
        </>
      )}
    </Dropdown>
  );
}
