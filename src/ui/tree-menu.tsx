import { useEffect, useRef, useState } from 'preact/hooks';
import type { Session } from '../storage/session.ts';
import { treeName } from '../storage/tree-files.ts';
import { Dropdown } from './dropdown.tsx';
import { Icon } from './icons.tsx';

interface NameFormProps {
  label: string;
  initial?: string;
  /** Returns the reason the name was refused, if any. */
  onSubmit: (name: string) => string | undefined | Promise<string | undefined>;
  onCancel: () => void;
}

/** A name to type, with a tick beside it to confirm. Escape cancels, and so does confirming without a change. */
function NameForm({ label, initial = '', onSubmit, onCancel }: NameFormProps) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  // The form only appears when asked for, so typing can start at once.
  useEffect(() => input.current?.select(), []);
  const submit = async (event: Event) => {
    event.preventDefault();
    if (name.trim() === initial) onCancel();
    else setProblem(await onSubmit(name));
  };
  return (
    <form
      class="name-form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // Otherwise the whole menu would close.
        event.stopPropagation();
        onCancel();
      }}
    >
      <input ref={input} type="text" autocomplete="off" aria-label={label} placeholder={label} value={name} onInput={(event) => setName(event.currentTarget.value)} />
      <button class="icon" title="Save name" aria-label="Save name"><Icon name="confirm" /></button>
      {problem && <p class="error" role="alert">{problem}</p>}
    </form>
  );
}

/** Lists the family trees in the data repo, and creates or renames them. */
export function TreeChooser({ session, onDone }: { session: Session; onDone: () => void }) {
  const [form, setForm] = useState<'add' | 'rename'>();
  const { path, trees, saving } = session.state;
  return (
    <section class="trees">
      <h3>Family tree</h3>
      <ul>
        {trees.map((tree) =>
          tree === path && form === 'rename' ? (
            <li key="rename">
              <NameForm
                label="Name of this tree"
                initial={treeName(path)}
                onCancel={() => setForm(undefined)}
                onSubmit={async (name) => {
                  const problem = await session.renameTree(name);
                  if (problem === undefined) setForm(undefined);
                  return problem;
                }}
              />
            </li>
          ) : (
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
                <button type="button" class="icon" title="Rename this tree" aria-label="Rename this tree" onClick={() => setForm('rename')}>
                  <Icon name="edit" />
                </button>
              )}
            </li>
          ),
        )}
      </ul>
      {form === 'add' ? (
        <div class="new-tree">
          <NameForm
            label="Name of the new tree"
            onCancel={() => setForm(undefined)}
            onSubmit={(name) => {
              const problem = session.createTree(name);
              if (problem !== undefined) return problem;
              setForm(undefined);
              onDone();
              return undefined;
            }}
          />
        </div>
      ) : (
        <button type="button" class="icon" title="Add a tree" aria-label="Add a tree" onClick={() => setForm('add')}>
          <Icon name="add" />
        </button>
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
