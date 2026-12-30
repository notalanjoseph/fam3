import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { findBranches } from '../model/branches.ts';
import type { Branches } from '../model/branches.ts';
import { addPerson, createPerson } from '../model/edits.ts';
import { redactTree } from '../model/privacy.ts';
import { indexTree } from '../model/tree-index.ts';
import { serialiseTree } from '../model/serialise.ts';
import type { FamilyTree, Gender } from '../model/types.ts';
import { draftKey } from '../storage/session.ts';
import type { Session, SessionState } from '../storage/session.ts';
import { MAIN_TREE, treeName } from '../storage/tree-files.ts';
import { SelectField } from './fields.tsx';
import { FocusView } from './focus-view.tsx';
import { FullView } from './full-view.tsx';
import { Icon } from './icons.tsx';
import { Legend } from './legend.tsx';
import { Loading } from './loading.tsx';
import { enableOffline } from './offline.ts';
import { GENDER_OPTIONS } from './options.ts';
import { PersonPanel } from './person-panel.tsx';
import { SearchBox } from './search-box.tsx';
import { SettingsMenu } from './settings-menu.tsx';
import type { Generations, SettingsMenuProps } from './settings-menu.tsx';
import { Setup } from './setup.tsx';
import { applyTheme, currentTheme } from './theme.ts';
import { TreeMenu } from './tree-menu.tsx';

const HASH_PREFIX = '#person=';
const FULL_TREE_HASH = '#tree';

function personInAddress(): string {
  return location.hash.startsWith(HASH_PREFIX) ? decodeURIComponent(location.hash.slice(HASH_PREFIX.length)) : '';
}

/** Keeping the person in the address makes the browser's back button work. */
function focusOn(personId: string): void {
  location.hash = HASH_PREFIX + encodeURIComponent(personId);
}

function download({ tree, path }: SessionState): void {
  const url = URL.createObjectURL(new Blob([serialiseTree(tree)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${treeName(path)} draft.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function FirstPerson({ session }: { session: Session }) {
  const [name, setName] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  // Other trees are often about another family, so they need not start with the user.
  const isOwn = session.state.path === MAIN_TREE;
  return (
    <main class="centred">
      <form
        class="box"
        onSubmit={(event) => {
          event.preventDefault();
          session.apply(addPerson(session.state.tree, createPerson(name, { ...(isOwn && { lifeStatus: 'living' }), ...(gender && { gender }) })));
        }}
      >
        <h1>{isOwn ? 'Start with yourself' : 'Add the first person'}</h1>
        <p>You can add parents, partners, children and siblings from there.</p>
        <div class="field">
          <label for="first-name">{isOwn ? 'Your name' : 'Name'}</label>
          <input id="first-name" type="text" required autocomplete="off" value={name} onInput={(event) => setName(event.currentTarget.value)} />
        </div>
        <SelectField label="Gender (used for words such as sister or brother)" value={gender} options={GENDER_OPTIONS} onCommit={(value) => (setGender(value), [])} />
        <button class="primary">Add</button>
      </form>
    </main>
  );
}

function Conflict({ session }: { session: Session }) {
  return (
    <div class="banner banner-strong" role="alert">
      <p>
        <strong>The family tree was changed on another device.</strong> Your unsaved changes are still here, but
        they cannot be saved over the newer version. Download them first if you want to re-enter them.
      </p>
      <div class="row">
        <button type="button" onClick={() => download(session.state)}>Download my version</button>
        <button
          type="button"
          class="danger"
          onClick={() => confirm('Discard your unsaved changes and load the newer version?') && void session.reload({ discardDraft: true })}
        >
          Discard mine and load the newer version
        </button>
        <button type="button" onClick={() => session.keepEditing()}>Not now</button>
      </div>
    </div>
  );
}

function confirmLogOut(session: Session): void {
  const { path, trees, unsaved } = session.state;
  const unsavedTrees = trees.filter((tree) => (tree === path && unsaved) || session.hasDraft(tree)).map(treeName);
  const message =
    unsavedTrees.length > 0
      ? `You have changes that are not saved yet in: ${unsavedTrees.join(', ')}.\n\nIf you log out now, those changes will be lost. To keep them, choose Cancel and then Save.\n\nLog out anyway?`
      : 'Log out of your family tree?\n\nEverything is saved, and nothing will be deleted. You will need your access token to open it here again.';
  if (confirm(message)) session.disconnect();
}

interface ToolbarProps extends SettingsMenuProps {
  visibleTree: FamilyTree;
  isFullTree: boolean;
  personId: string | undefined;
  branches: Branches;
  /** Brings back the hidden branches of the full tree, when there are any. */
  onShowEveryone: (() => void) | undefined;
}

function Toolbar({ visibleTree, isFullTree, personId, branches, onShowEveryone, ...settings }: ToolbarProps) {
  const { session } = settings;
  const { unsaved, saving, canUndo, canRedo } = session.state;
  // On a phone, only the buttons that are useful at the moment are shown, so that they fit in one row.
  const name = ['toolbar', isFullTree && personId !== undefined && 'toolbar-full', !unsaved && !saving && 'toolbar-saved'];
  return (
    <header class={name.filter(Boolean).join(' ')}>
      <SearchBox tree={visibleTree} onPick={(person) => focusOn(person.id)} />
      {onShowEveryone && (
        <button type="button" class="show-everyone" title="Show the hidden branches again" onClick={onShowEveryone}>
          Show <span class="wide">everyone</span><span class="narrow">all</span>
        </button>
      )}
      <div class="row edits">
        <button type="button" class="step" aria-label="Undo" disabled={!canUndo} onClick={() => session.undo()}><Icon name="undo" /><span>Undo</span></button>
        <button type="button" class="step" aria-label="Redo" disabled={!canRedo} onClick={() => session.redo()}><Icon name="redo" /><span>Redo</span></button>
        <button type="button" class="primary" disabled={!unsaved || saving} onClick={() => void session.save()}>
          {saving ? 'Saving…' : unsaved ? 'Save' : 'Saved'}
        </button>
      </div>
      <div class="device">
        {personId !== undefined && <Legend theme={settings.theme} branches={branches} />}
        <SettingsMenu {...settings} />
        <button type="button" class="icon" title="Log out" aria-label="Log out" onClick={() => confirmLogOut(session)}>
          <Icon name="leave" />
        </button>
      </div>
      <span class="visually-hidden" role="status">{unsaved ? 'Unsaved changes' : 'All changes saved'}</span>
    </header>
  );
}

export function App({ session }: { session: Session }) {
  const [, refresh] = useState(0);
  const [addressId, setAddressId] = useState(personInAddress);
  const [otherTab, setOtherTab] = useState(false);
  const [showPrivate, setShowPrivate] = useState(false);
  const [isFullTree, setIsFullTree] = useState(location.hash === FULL_TREE_HASH);
  /** Closing the details with the keyboard should not lose the place in the page. */
  const wasClosed = useRef(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [hasUpdate, setHasUpdate] = useState(false);
  const [theme, setTheme] = useState(currentTheme);
  const [generations, setGenerations] = useState<Generations>({ up: 2, down: 2 });

  useEffect(() => {
    const update = () => refresh((count) => count + 1);
    const unsubscribe = session.subscribe(update);
    // The session may already have changed between the first render and this effect.
    update();
    return () => {
      unsubscribe();
    };
  }, [session]);
  useEffect(() => enableOffline(() => setHasUpdate(true)), []);
  useEffect(() => {
    const onHash = () => {
      const full = location.hash === FULL_TREE_HASH;
      setIsFullTree(full);
      // The full tree keeps marking whoever was open before.
      if (!full) setAddressId(personInAddress());
    };
    const onStorage = (event: StorageEvent) => {
      if (session.repo && event.key === draftKey(session.repo, session.state.path)) setOtherTab(true);
    };
    addEventListener('hashchange', onHash);
    addEventListener('storage', onStorage);
    return () => {
      removeEventListener('hashchange', onHash);
      removeEventListener('storage', onStorage);
    };
  }, [session]);

  const { phase, tree, path, problem, conflict } = session.state;
  // The toolbar does not name the open tree, so the browser tab does.
  useEffect(() => {
    document.title = phase === 'ready' && path !== MAIN_TREE ? `${treeName(path)} - Family tree` : 'Family tree';
  }, [phase, path]);
  // The tree greets a new visitor, but does not hold up someone who has just logged out.
  const [isGrown, setIsGrown] = useState(false);
  useEffect(() => {
    if (phase === 'ready' || phase === 'failed') setIsGrown(true);
  }, [phase]);
  const visibleTree = useMemo(() => (showPrivate ? tree : redactTree(tree)), [tree, showPrivate]);
  // The first person stands in when nobody is marked as the starting person.
  const branches = useMemo(
    () => findBranches(indexTree(visibleTree), visibleTree.startPersonId ?? visibleTree.people[0]?.id),
    [visibleTree],
  );
  const loadPhoto = (path: string) => session.photoUrl(path);
  if (phase === 'loading' || (phase === 'setup' && !isGrown)) return <Loading onGrown={() => setIsGrown(true)} />;
  if (phase === 'setup') return <Setup session={session} />;
  if (phase === 'failed') {
    return (
      <main class="centred">
        <div class="box">
          <h1>{treeName(session.state.path)} could not be opened</h1>
          <p class="error" role="alert">{problem}</p>
          <p>Nothing has been changed.</p>
          <div class="row">
            <button type="button" class="primary" onClick={() => void session.reload()}>Try again</button>
            <TreeMenu session={session} />
            <button
              type="button"
              onClick={() => confirmLogOut(session)}
            >
              Use a different token
            </button>
          </div>
        </div>
      </main>
    );
  }

  const person =
    tree.people.find(({ id }) => id === addressId) ??
    tree.people.find(({ id }) => id === tree.startPersonId) ??
    tree.people[0];
  return (
    <div class="app">
      <Toolbar
        session={session}
        visibleTree={visibleTree}
        isFullTree={isFullTree}
        personId={person?.id}
        branches={branches}
        onShowEveryone={person && isFullTree && collapsed.size > 0 ? () => setCollapsed(new Set()) : undefined}
        generations={person && !isFullTree ? generations : undefined}
        onGenerations={setGenerations}
        theme={theme}
        onTheme={(next) => (applyTheme(next), setTheme(next))}
        showPrivate={showPrivate}
        onShowPrivate={setShowPrivate}
      />
      {conflict && <Conflict session={session} />}
      {problem && <p class="banner" role="alert">{problem}</p>}
      {hasUpdate && (
        <p class="banner" role="status">
          A new version of the app is ready.{' '}
          <button type="button" onClick={() => location.reload()}>Use it now</button>
        </p>
      )}
      {otherTab && (
        <p class="banner" role="alert">
          The tree was edited in another tab.{' '}
          <button type="button" onClick={() => location.reload()}>Load that version</button>
        </p>
      )}
      {person && isFullTree && (
        <main class="workspace workspace-full">
          <FullView
            tree={visibleTree}
            focusId={person.id}
            collapsed={collapsed}
            onCollapse={setCollapsed}
            onOpen={focusOn}
            loadPhoto={loadPhoto}
            theme={theme}
            branches={branches}
            takesFocus={wasClosed.current}
          />
        </main>
      )}
      {person && !isFullTree && (
        <main class={`workspace branch-${branches.of(person.id)}`}>
          <FocusView tree={visibleTree} focusId={person.id} generations={generations} onFocus={focusOn} loadPhoto={loadPhoto} theme={theme} branches={branches} />
          <PersonPanel
            key={person.id}
            tree={tree}
            visibleTree={visibleTree}
            showPrivate={showPrivate}
            person={person}
            apply={(next) => session.apply(next)}
            onClose={() => {
              wasClosed.current = true;
              location.hash = FULL_TREE_HASH;
            }}
            onFocus={focusOn}
            addPhoto={(photo) => session.addPhoto(photo)}
            loadPhoto={loadPhoto}
          />
        </main>
      )}
      {!person && <FirstPerson key={session.state.path} session={session} />}
    </div>
  );
}
