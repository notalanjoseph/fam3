import { useEffect, useRef, useState } from 'preact/hooks';
import type { Session } from '../storage/session.ts';
import { treeName } from '../storage/tree-files.ts';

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
          <input type="text" required autocomplete="off" value={name} onInput={(event) => setName(event.currentTarget.value)} />
          <button>{action}</button>
        </div>
      </label>
      {problem && <p class="error" role="alert">{problem}</p>}
    </form>
  );
}

/** Lists the family trees in the data repo, and creates or renames them. */
export function TreeMenu({ session }: { session: Session }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const { path, trees, saving } = session.state;
  const close = () => {
    if (menu.current) menu.current.open = false;
  };

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    addEventListener('pointerdown', onPointerDown);
    return () => removeEventListener('pointerdown', onPointerDown);
  }, []);

  return (
    <details
      class="tree-menu"
      ref={menu}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <summary title="Switch, add or rename trees">{treeName(path)}</summary>
      <div class="box">
        <ul>
          {trees.map((tree) => (
            <li key={tree}>
              <button
                type="button"
                aria-current={tree === path ? 'true' : undefined}
                disabled={saving}
                onClick={() => {
                  close();
                  if (tree !== path) void session.openTree(tree);
                }}
              >
                {treeName(tree)}
                {session.hasDraft(tree) && <small> unsaved</small>}
              </button>
            </li>
          ))}
        </ul>
        <NameForm
          label="New tree"
          action="Create"
          onSubmit={(name) => {
            const problem = session.createTree(name);
            if (problem === undefined) close();
            return problem;
          }}
        />
        <NameForm
          label="Rename this tree"
          action="Rename"
          initial={treeName(path)}
          onSubmit={(name) => session.renameTree(name)}
        />
      </div>
    </details>
  );
}
