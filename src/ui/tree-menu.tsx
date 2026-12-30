import { useEffect, useRef, useState } from 'preact/hooks';
import type { Session } from '../storage/session.ts';
import { treeName } from '../storage/tree-files.ts';
import { Dropdown } from './dropdown.tsx';
import { Icon } from './icons.tsx';

interface NameFormProps {
  label: string;
  action: string;
  initial?: string;
  /** Returns the reason the name was refused, if any. */
  onSubmit: (name: string) => string | undefined | Promise<string | undefined>;
}

function NameForm({ label, action, initial = '', onSubmit }: NameFormProps) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  // The form only appears when asked for, so typing can start at once.
  useEffect(() => input.current?.select(), []);
  useEffect(() => setName(initial), [initial]);
  const submit = async (event: Event) => {
    event.preventDefault();
    const refused = await onSubmit(name);
    setProblem(refused);
    if (refused === undefined) setName(initial);
  };
  return (
    <form class="field" onSubmit={submit}>
      <label>
        {label}
        <div class="row">
          <input ref={input} type="text" required autocomplete="off" value={name} onInput={(event) => setName(event.currentTarget.value)} />
          <button>{action}</button>
        </div>
      </label>
      {problem && <p class="error" role="alert">{problem}</p>}
    </form>
  );
}

/** Lists the family trees in the data repo, and creates or renames them. */
export function TreeChooser({ session, onDone }: { session: Session; onDone: () => void }) {
  const [form, setForm] = useState<'add' | 'rename'>();
  const { path, trees, saving } = session.state;
  const toggle = (next: 'add' | 'rename') => setForm(form === next ? undefined : next);
  return (
    <section class="trees">
      <div class="setting">
        <h3>Family tree</h3>
        <button type="button" class="icon" title="Add a tree" aria-label="Add a tree" aria-expanded={form === 'add'} onClick={() => toggle('add')}>
          <Icon name="add" />
        </button>
      </div>
      {form === 'add' && (
        <NameForm
          label="New tree"
          action="Create"
          onSubmit={(name) => {
            const problem = session.createTree(name);
            if (problem !== undefined) return problem;
            setForm(undefined);
            onDone();
            return undefined;
          }}
        />
      )}
      <ul>
        {trees.map((tree) => (
          <li key={tree}>
            <button
              type="button"
              aria-current={tree === path ? 'true' : undefined}
              disabled={saving}
              onClick={() => {
                setForm(undefined);
                onDone();
                if (tree !== path) void session.openTree(tree);
              }}
            >
              {treeName(tree)}
              {session.hasDraft(tree) && <small> unsaved</small>}
            </button>
            {tree === path && (
              <button type="button" class="icon" title="Rename this tree" aria-label="Rename this tree" aria-expanded={form === 'rename'} onClick={() => toggle('rename')}>
                <Icon name="edit" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {form === 'rename' && (
        <NameForm
          label={`New name for ${treeName(path)}`}
          action="Rename"
          initial={treeName(path)}
          onSubmit={async (name) => {
            const problem = await session.renameTree(name);
            if (problem === undefined) setForm(undefined);
            return problem;
          }}
        />
      )}
    </section>
  );
}

/** The trees on their own, for when the open one cannot be shown. */
export function TreeMenu({ session }: { session: Session }) {
  return (
    <Dropdown class="tree-menu" title="Switch, add or rename trees" button={treeName(session.state.path)}>
      {(close) => <TreeChooser session={session} onDone={close} />}
    </Dropdown>
  );
}
