import { parseTree, serialiseTree } from '../model/serialise.ts';
import { emptyTree } from '../model/types.ts';
import type { FamilyTree } from '../model/types.ts';
import { newErrors } from '../model/validate.ts';
import type { Issue } from '../model/validate.ts';
import { ConflictError, GitHubError, GitHubStore } from './github.ts';
import type { NewPhoto, RepoSettings, Snapshot } from './github.ts';
import { BrowserPhotoCache } from './photo-cache.ts';
import type { PhotoCache } from './photo-cache.ts';
import { MAIN_TREE, sortTrees, treeName, treeNameProblem, treePath } from './tree-files.ts';

export interface RemoteStore {
  listTrees(): Promise<string[]>;
  load(path: string): Promise<Snapshot>;
  save(base: Snapshot, text: string, message: string, photos: NewPhoto[], path: string): Promise<Snapshot>;
  rename(from: string, to: string, base: Snapshot, message: string): Promise<Snapshot>;
  loadPhoto(path: string, commit: string): Promise<Blob>;
}

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SessionState {
  phase: 'setup' | 'loading' | 'ready' | 'failed';
  tree: FamilyTree;
  /** Where the open tree is stored in the data repo. */
  path: string;
  /** Every tree in the data repo, plus new ones that only exist on this device. */
  trees: string[];
  /** True when the tree differs from the last version loaded or saved. */
  unsaved: boolean;
  saving: boolean;
  /** True when the draft was based on a version that has since been replaced. */
  conflict: boolean;
  canUndo: boolean;
  canRedo: boolean;
  problem?: string;
}

interface Draft {
  base: Snapshot;
  tree: string;
}

const SETTINGS_KEY = 'fam3.settings';
const UNDO_LIMIT = 200;

type Repo = Pick<RepoSettings, 'owner' | 'repo'>;

function storageKey(kind: string, { owner, repo }: Repo, path = MAIN_TREE): string {
  const key = `fam3.${kind}:${`${owner}/${repo}`.toLowerCase()}`;
  return path === MAIN_TREE ? key : `${key}:${path}`;
}

export function draftKey(repo: Repo, path?: string): string {
  return storageKey('draft', repo, path);
}

/** The last version loaded or saved, for reading without a connection. */
function copyKey(repo: Repo, path: string): string {
  return storageKey('copy', repo, path);
}

/** Which trees this device knows about, and which one was open last. */
interface TreeIndex {
  current: string;
  trees: string[];
}

/** The undo history of a tree that is not open. It only fits the exact version it was made for. */
interface History {
  past: FamilyTree[];
  future: FamilyTree[];
  text: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function parseJson(text: string | null): unknown {
  try {
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isSettings(value: unknown): value is RepoSettings {
  const { owner, repo, token } = (value ?? {}) as Partial<RepoSettings>;
  return typeof owner === 'string' && typeof repo === 'string' && typeof token === 'string';
}

function isSnapshot(value: unknown): value is Snapshot {
  return typeof (value as Partial<Snapshot> | undefined)?.commit === 'string';
}

function isTreeIndex(value: unknown): value is TreeIndex {
  const { current, trees } = (value ?? {}) as Partial<TreeIndex>;
  return typeof current === 'string' && Array.isArray(trees) && trees.every((path) => typeof path === 'string');
}

function isDraft(value: unknown): value is Draft {
  const { base, tree } = (value ?? {}) as Partial<Draft>;
  return typeof tree === 'string' && typeof base?.commit === 'string';
}

/** Holds the open family tree, its undo history and its draft, and talks to the data repo. */
export class Session {
  readonly #storage: KeyValueStorage;
  readonly #connect: (settings: RepoSettings) => RemoteStore;
  readonly #listeners = new Set<() => void>();
  readonly #photos: PhotoCache;
  readonly #photoUrls = new Map<string, Promise<string | undefined>>();
  #settings: RepoSettings | undefined;
  #remote: RemoteStore | undefined;
  #base: Snapshot = { commit: '' };
  /** The base tree in standard form, for telling whether anything changed. */
  #baseText = '';
  /** False when the device had no room for the draft, so it only exists in memory. */
  #isDraftStored = true;
  /** Trees made on this device that have not been saved yet. */
  readonly #newPaths = new Set<string>();
  readonly #histories = new Map<string, History>();
  /** Counts openings, so that a slow answer for a tree already left behind is ignored. */
  #opening = 0;
  #past: FamilyTree[] = [];
  #future: FamilyTree[] = [];
  #state: SessionState = {
    phase: 'loading',
    tree: emptyTree(),
    path: MAIN_TREE,
    trees: [MAIN_TREE],
    unsaved: false,
    saving: false,
    conflict: false,
    canUndo: false,
    canRedo: false,
  };

  constructor(
    storage: KeyValueStorage,
    connect: (settings: RepoSettings) => RemoteStore = (settings) => new GitHubStore(settings),
    photos: PhotoCache = new BrowserPhotoCache(),
  ) {
    this.#photos = photos;
    this.#storage = storage;
    this.#connect = connect;
  }

  get state(): SessionState {
    return this.#state;
  }

  get repo(): { owner: string; repo: string } | undefined {
    return this.#settings && { owner: this.#settings.owner, repo: this.#settings.repo };
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #update(changes: Partial<SessionState>): void {
    this.#state = {
      ...this.#state,
      ...changes,
      canUndo: this.#past.length > 0,
      canRedo: this.#future.length > 0,
    };
    for (const listener of this.#listeners) listener();
  }

  /** Opens the repo remembered on this device, or asks for one. */
  async start(): Promise<void> {
    const settings = parseJson(this.#storage.getItem(SETTINGS_KEY));
    if (!isSettings(settings)) {
      this.#update({ phase: 'setup' });
      return;
    }
    this.#use(settings, this.#connect(settings));
    await this.reload();
  }

  /** Tries the settings, and remembers them only if they work. Throws when they do not. */
  async connect(settings: RepoSettings): Promise<void> {
    const remote = this.#connect(settings);
    await remote.listTrees();
    this.#storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    this.#use(settings, remote);
    await this.reload();
  }

  #use(settings: RepoSettings, remote: RemoteStore): void {
    this.#settings = settings;
    this.#remote = remote;
    const index = parseJson(this.#storage.getItem(storageKey('trees', settings)));
    if (isTreeIndex(index)) this.#update({ path: index.current, trees: index.trees });
    else this.#update({ path: MAIN_TREE, trees: [MAIN_TREE] });
  }

  /** Lists the given trees, along with any that only exist on this device. */
  #setTrees(path: string, remotePaths: readonly string[]): void {
    const local = this.#state.trees.filter((known) => this.hasDraft(known));
    const trees = sortTrees([...remotePaths, ...local, path]);
    this.#update({ path, trees });
    if (!this.#settings) return;
    try {
      const index: TreeIndex = { current: path, trees };
      this.#storage.setItem(storageKey('trees', this.#settings), JSON.stringify(index));
    } catch {
      // Only the choice of tree is forgotten when the app next opens.
    }
  }

  /** Removes the token, photos and all drafts from this device. The data repo is not touched. */
  disconnect(): void {
    if (this.#settings) {
      for (const path of this.#state.trees) {
        this.#storage.removeItem(draftKey(this.#settings, path));
        this.#storage.removeItem(copyKey(this.#settings, path));
      }
      this.#storage.removeItem(storageKey('trees', this.#settings));
    }
    this.#storage.removeItem(SETTINGS_KEY);
    this.#newPaths.clear();
    this.#histories.clear();
    this.#opening += 1;
    void this.#photos.clear();
    for (const url of this.#photoUrls.values()) void url.then((made) => made && URL.revokeObjectURL(made));
    this.#photoUrls.clear();
    this.#settings = undefined;
    this.#remote = undefined;
    this.#past = [];
    this.#future = [];
    this.#update({ phase: 'setup', tree: emptyTree(), path: MAIN_TREE, trees: [MAIN_TREE], unsaved: false, conflict: false, problem: undefined });
  }

  /** Loads the latest version. A draft on this device is kept unless `discardDraft` is set. */
  async reload({ discardDraft = false } = {}): Promise<void> {
    if (!this.#remote || !this.#settings) return;
    const remote = this.#remote;
    const settings = this.#settings;
    this.#opening += 1;
    const opening = this.#opening;
    let { path } = this.#state;
    this.#update({ phase: 'loading', problem: undefined });
    try {
      let [trees, snapshot] = await Promise.all([remote.listTrees(), remote.load(path)]);
      if (opening !== this.#opening) return;
      if (discardDraft) this.#storage.removeItem(draftKey(settings, path));
      const isGone = snapshot.text === undefined && !this.hasDraft(path) && !this.#newPaths.has(path);
      const fallback = sortTrees(trees)[0];
      // The tree may have been renamed or deleted elsewhere, so open one that still exists.
      if (isGone && fallback !== undefined) {
        path = fallback;
        snapshot = await remote.load(path);
        if (opening !== this.#opening) return;
      }
      this.#setTrees(path, trees);
      this.#openWithDraft(snapshot);
    } catch (error) {
      if (opening !== this.#opening) return;
      const draft = this.#readDraft();
      const offline = error instanceof GitHubError && error.failure === 'offline';
      const copy = parseJson(this.#storage.getItem(copyKey(settings, path)));
      const problem = 'You are offline. This is the last copy on this device, and saving needs a connection.';
      if (offline && draft) this.#open(draft.base, draft, { problem });
      else if (offline && isSnapshot(copy)) this.#open(copy, undefined, { problem });
      else if (offline) {
        this.#update({
          phase: 'failed',
          problem: `You are offline, and there is no copy of "${treeName(path)}" on this device.`,
        });
      } else this.#update({ phase: 'failed', problem: messageOf(error) });
    }
  }

  hasDraft(path: string): boolean {
    return this.#settings !== undefined && this.#storage.getItem(draftKey(this.#settings, path)) !== null;
  }

  /** Prepares to leave the open tree. Returns the reason when that would lose changes. */
  #leave(): string | undefined {
    const { phase, saving, unsaved, path, tree } = this.#state;
    if (saving) return 'Wait until saving has finished.';
    if (phase !== 'ready') return undefined;
    if (unsaved && !this.#isDraftStored) return 'Save this tree first, because this device could not store your draft.';
    this.#histories.set(path, { past: this.#past, future: this.#future, text: serialiseTree(tree) });
    return undefined;
  }

  /** Switches to another tree. Unsaved changes in the open one stay on this device. */
  async openTree(path: string): Promise<void> {
    const problem = this.#leave();
    if (problem !== undefined) {
      this.#update({ problem });
      return;
    }
    this.#setTrees(path, this.#state.trees.filter((known) => !this.#isUnused(known)));
    await this.reload();
  }

  /** A new tree that was left without adding anyone. */
  #isUnused(path: string): boolean {
    return this.#newPaths.has(path) && !this.hasDraft(path);
  }

  /** Starts an empty tree, which reaches the data repo when it is first saved. */
  createTree(name: string): string | undefined {
    const problem = treeNameProblem(name, this.#state.trees) ?? this.#leave();
    if (problem !== undefined) return problem;
    const path = treePath(name);
    const others = this.#state.trees.filter((known) => !this.#isUnused(known));
    this.#newPaths.add(path);
    this.#opening += 1;
    this.#setTrees(path, others);
    this.#open({ commit: this.#base.commit });
    return undefined;
  }

  /** Renames the open tree. Returns the reason if that was not possible. */
  async renameTree(name: string): Promise<string | undefined> {
    const { path: from, trees, saving, unsaved } = this.#state;
    if (!this.#remote || !this.#settings) return 'Not connected.';
    if (name.trim() === treeName(from)) return undefined;
    const others = trees.filter((known) => known !== from);
    const problem = treeNameProblem(name, others);
    if (problem !== undefined) return problem;
    if (saving) return 'Wait until saving has finished.';
    const to = treePath(name);

    if (this.#base.text !== undefined) {
      if (unsaved) return 'Save your changes before renaming this tree.';
      this.#update({ saving: true });
      try {
        this.#base = await this.#remote.rename(from, to, this.#base, `Rename ${treeName(from)} to ${treeName(to)}`);
      } catch (error) {
        if (error instanceof ConflictError) return 'This tree was changed on another device. Reload the page first.';
        return messageOf(error);
      } finally {
        this.#update({ saving: false });
      }
      this.#storage.removeItem(copyKey(this.#settings, from));
    } else {
      this.#newPaths.add(to);
    }
    // The draft, if any, moves with the tree.
    this.#storage.removeItem(draftKey(this.#settings, from));
    this.#newPaths.delete(from);
    this.#histories.delete(from);
    this.#update({ path: to });
    this.#setTrees(to, others);
    if (this.#base.text !== undefined) this.#keepCopy(this.#base);
    this.#show(this.#state.tree);
    return undefined;
  }

  #readDraft(): Draft | undefined {
    if (!this.#settings) return undefined;
    const draft = parseJson(this.#storage.getItem(draftKey(this.#settings, this.#state.path)));
    return isDraft(draft) ? draft : undefined;
  }

  #keepCopy(snapshot: Snapshot): void {
    if (!this.#settings) return;
    const key = copyKey(this.#settings, this.#state.path);
    try {
      this.#storage.setItem(key, JSON.stringify(snapshot));
    } catch {
      // The space matters more for drafts. An outdated copy would mislead, so remove it.
      this.#storage.removeItem(key);
    }
  }

  #openWithDraft(snapshot: Snapshot): void {
    this.#keepCopy(snapshot);
    const draft = this.#readDraft();
    if (!draft) this.#open(snapshot);
    else if (draft.base.text === snapshot.text) this.#open(snapshot, draft);
    else this.#open(draft.base, draft, { conflict: true });
  }

  #open(base: Snapshot, draft?: Draft, changes: Partial<SessionState> = {}): void {
    try {
      const baseTree = base.text === undefined ? emptyTree() : parseTree(base.text);
      const tree = draft ? parseTree(draft.tree) : baseTree;
      this.#base = base;
      this.#baseText = serialiseTree(baseTree);
      const history = this.#histories.get(this.#state.path);
      const fits = history !== undefined && history.text === serialiseTree(tree);
      this.#past = fits ? history.past : [];
      this.#future = fits ? history.future : [];
      this.#isDraftStored = true;
      this.#update({
        phase: 'ready',
        conflict: false,
        problem: undefined,
        saving: false,
        ...changes,
        tree,
        unsaved: serialiseTree(tree) !== this.#baseText,
      });
    } catch (error) {
      this.#update({ phase: 'failed', problem: messageOf(error) });
    }
  }

  #show(tree: FamilyTree): void {
    const text = serialiseTree(tree);
    const unsaved = text !== this.#baseText;
    let problem: string | undefined;
    if (this.#settings) {
      const key = draftKey(this.#settings, this.#state.path);
      this.#isDraftStored = true;
      try {
        if (unsaved) this.#storage.setItem(key, JSON.stringify({ base: this.#base, tree: text } satisfies Draft));
        else this.#storage.removeItem(key);
      } catch {
        this.#isDraftStored = false;
        problem = 'This device could not store your draft. Save now to avoid losing changes.';
      }
    }
    this.#update({ tree, unsaved, problem });
  }

  /** Applies an edit unless it introduces an impossible fact. Returns the errors that blocked it. */
  apply(tree: FamilyTree): Issue[] {
    const errors = newErrors(this.#state.tree, tree);
    if (errors.length > 0) return errors;
    if (serialiseTree(tree) === serialiseTree(this.#state.tree)) return [];
    this.#past = [...this.#past, this.#state.tree].slice(-UNDO_LIMIT);
    this.#future = [];
    this.#show(tree);
    return [];
  }

  undo(): void {
    const previous = this.#past.pop();
    if (!previous) return;
    this.#future.push(this.#state.tree);
    this.#show(previous);
  }

  redo(): void {
    const next = this.#future.pop();
    if (!next) return;
    this.#past.push(this.#state.tree);
    this.#show(next);
  }

  /** Keeps a photo on this device until the next save. Returns the path to store on the person. */
  async addPhoto(photo: Blob): Promise<string> {
    const path = `photos/${crypto.randomUUID()}.jpg`;
    await this.#photos.set(path, photo);
    return path;
  }

  /** An address for showing a photo, or undefined when it cannot be loaded right now. */
  photoUrl(path: string): Promise<string | undefined> {
    const known = this.#photoUrls.get(path);
    if (known) return known;
    const url = this.#readPhoto(path).then(
      (photo) => URL.createObjectURL(photo),
      () => {
        this.#photoUrls.delete(path);
        return undefined;
      },
    );
    this.#photoUrls.set(path, url);
    return url;
  }

  async #readPhoto(path: string): Promise<Blob> {
    const held = await this.#photos.get(path);
    if (held) return held;
    if (!this.#remote) throw new Error('Not connected.');
    const photo = await this.#remote.loadPhoto(path, this.#base.commit);
    await this.#photos.set(path, photo);
    return photo;
  }

  /** Photos the tree uses that the last saved version did not. */
  async #newPhotos(tree: FamilyTree): Promise<NewPhoto[]> {
    const saved = new Set(parseTree(this.#baseText).people.map((person) => person.photo));
    const photos: NewPhoto[] = [];
    for (const { photo: path, displayName } of tree.people) {
      if (path === undefined || saved.has(path)) continue;
      const photo = await this.#photos.get(path);
      if (!photo) throw new Error(`The photo of ${displayName} is no longer on this device. Choose it again, then save.`);
      photos.push({ path, photo });
    }
    return photos;
  }

  /** Commits the tree. Edits made while saving stay as a new draft. */
  async save(): Promise<void> {
    if (!this.#remote || this.#state.saving || !this.#state.unsaved) return;
    const { tree, path } = this.#state;
    const text = serialiseTree(tree);
    this.#update({ saving: true, problem: undefined });
    try {
      const photos = await this.#newPhotos(tree);
      this.#base = await this.#remote.save(this.#base, text, `Update ${treeName(path)}`, photos, path);
      this.#newPaths.delete(path);
      this.#baseText = text;
      this.#keepCopy(this.#base);
      this.#show(this.#state.tree);
      this.#update({ saving: false, conflict: false });
    } catch (error) {
      if (error instanceof ConflictError) this.#update({ saving: false, conflict: true });
      else this.#update({ saving: false, problem: messageOf(error) });
    }
  }

  /** Hides the conflict message. Saving again shows it once more. */
  keepEditing(): void {
    this.#update({ conflict: false });
  }
}
