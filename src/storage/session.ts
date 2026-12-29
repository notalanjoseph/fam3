import { parseTree, serialiseTree } from '../model/serialise.ts';
import { emptyTree } from '../model/types.ts';
import type { FamilyTree } from '../model/types.ts';
import { newErrors } from '../model/validate.ts';
import type { Issue } from '../model/validate.ts';
import { ConflictError, GitHubError, GitHubStore } from './github.ts';
import type { NewPhoto, RepoSettings, Snapshot } from './github.ts';
import { BrowserPhotoCache } from './photo-cache.ts';
import type { PhotoCache } from './photo-cache.ts';

export interface RemoteStore {
  load(): Promise<Snapshot>;
  save(base: Snapshot, text: string, message: string, photos: NewPhoto[]): Promise<Snapshot>;
  loadPhoto(path: string, commit: string): Promise<Blob>;
}

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SessionState {
  phase: 'setup' | 'loading' | 'ready' | 'failed';
  tree: FamilyTree;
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

export function draftKey({ owner, repo }: Pick<RepoSettings, 'owner' | 'repo'>): string {
  return `fam3.draft:${owner}/${repo}`.toLowerCase();
}

/** The last version loaded or saved, for reading without a connection. */
function copyKey({ owner, repo }: Pick<RepoSettings, 'owner' | 'repo'>): string {
  return `fam3.copy:${owner}/${repo}`.toLowerCase();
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
  #past: FamilyTree[] = [];
  #future: FamilyTree[] = [];
  #state: SessionState = {
    phase: 'loading',
    tree: emptyTree(),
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
    this.#settings = settings;
    this.#remote = this.#connect(settings);
    await this.reload();
  }

  /** Tries the settings, and remembers them only if they work. Throws when they do not. */
  async connect(settings: RepoSettings): Promise<void> {
    const remote = this.#connect(settings);
    const snapshot = await remote.load();
    this.#storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    this.#settings = settings;
    this.#remote = remote;
    this.#openWithDraft(snapshot);
  }

  /** Removes the token, photos and any draft from this device. The data repo is not touched. */
  disconnect(): void {
    if (this.#settings) {
      this.#storage.removeItem(draftKey(this.#settings));
      this.#storage.removeItem(copyKey(this.#settings));
    }
    this.#storage.removeItem(SETTINGS_KEY);
    void this.#photos.clear();
    for (const url of this.#photoUrls.values()) void url.then((made) => made && URL.revokeObjectURL(made));
    this.#photoUrls.clear();
    this.#settings = undefined;
    this.#remote = undefined;
    this.#past = [];
    this.#future = [];
    this.#update({ phase: 'setup', tree: emptyTree(), unsaved: false, conflict: false, problem: undefined });
  }

  /** Loads the latest version. A draft on this device is kept unless `discardDraft` is set. */
  async reload({ discardDraft = false } = {}): Promise<void> {
    if (!this.#remote || !this.#settings) return;
    this.#update({ phase: 'loading', problem: undefined });
    try {
      const snapshot = await this.#remote.load();
      if (discardDraft) this.#storage.removeItem(draftKey(this.#settings));
      this.#openWithDraft(snapshot);
    } catch (error) {
      const draft = this.#readDraft();
      const offline = error instanceof GitHubError && error.failure === 'offline';
      const copy = parseJson(this.#storage.getItem(copyKey(this.#settings)));
      const problem = 'You are offline. This is the last copy on this device, and saving needs a connection.';
      if (offline && draft) this.#open(draft.base, draft, { problem });
      else if (offline && isSnapshot(copy)) this.#open(copy, undefined, { problem });
      else this.#update({ phase: 'failed', problem: messageOf(error) });
    }
  }

  #readDraft(): Draft | undefined {
    if (!this.#settings) return undefined;
    const draft = parseJson(this.#storage.getItem(draftKey(this.#settings)));
    return isDraft(draft) ? draft : undefined;
  }

  #keepCopy(snapshot: Snapshot): void {
    if (!this.#settings) return;
    try {
      this.#storage.setItem(copyKey(this.#settings), JSON.stringify(snapshot));
    } catch {
      // The space matters more for drafts. An outdated copy would mislead, so remove it.
      this.#storage.removeItem(copyKey(this.#settings));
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
      this.#past = [];
      this.#future = [];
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
      const key = draftKey(this.#settings);
      try {
        if (unsaved) this.#storage.setItem(key, JSON.stringify({ base: this.#base, tree: text } satisfies Draft));
        else this.#storage.removeItem(key);
      } catch {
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
    const { tree } = this.#state;
    const text = serialiseTree(tree);
    this.#update({ saving: true, problem: undefined });
    try {
      const photos = await this.#newPhotos(tree);
      this.#base = await this.#remote.save(this.#base, text, 'Update family tree', photos);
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
