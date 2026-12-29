import { isTreeFile, MAIN_TREE, TREE_FOLDER } from './tree-files.ts';

export interface RepoSettings {
  owner: string;
  repo: string;
  token: string;
}

/** One tree's file as it was at one commit. `text` is undefined until the first save. */
export interface Snapshot {
  commit: string;
  text?: string;
}

export interface NewPhoto {
  path: string;
  photo: Blob;
}

export type GitHubFailure =
  | 'bad-token'
  | 'not-allowed'
  | 'not-found'
  | 'empty-repo'
  | 'public-repo'
  | 'name-taken'
  | 'rate-limited'
  | 'offline'
  | 'unexpected';

export class GitHubError extends Error {
  readonly failure: GitHubFailure;
  constructor(failure: GitHubFailure, message: string) {
    super(message);
    this.name = 'GitHubError';
    this.failure = failure;
  }
}

/** The tree's file changed after it was loaded, so saving would overwrite someone's work. */
export class ConflictError extends Error {
  constructor() {
    super('The family tree was changed on another device after you opened it.');
    this.name = 'ConflictError';
  }
}

const API = 'https://api.github.com';
const TIMEOUT_MS = 30_000;
const SAVE_ATTEMPTS = 3;

/** A file to add or replace in a commit. A null sha deletes it. */
interface FileChange {
  path: string;
  mode: string;
  type: string;
  content?: string;
  sha?: string | null;
}

function fileChange(path: string, change: Pick<FileChange, 'content' | 'sha'>): FileChange {
  return { path, mode: '100644', type: 'blob', ...change };
}

/** Tree names may contain spaces and any script, so each part of the path is encoded. */
function contentsPath(path: string, commit: string): string {
  return `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${commit}`;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  raw?: boolean;
}

function describeFailure(response: Response): GitHubError {
  const limited = response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after');
  if (response.status === 429 || (response.status === 403 && limited)) {
    return new GitHubError('rate-limited', 'GitHub is limiting requests. Wait a few minutes and try again.');
  }
  switch (response.status) {
    case 401:
      return new GitHubError('bad-token', 'GitHub rejected the token. It may be mistyped, expired or revoked.');
    case 403:
      return new GitHubError(
        'not-allowed',
        'The token is not allowed to do this. It needs "Contents: Read and write" on the data repo.',
      );
    case 404:
      return new GitHubError(
        'not-found',
        'The repo was not found. Check its name, and that the token has access to it.',
      );
    default:
      return new GitHubError('unexpected', `GitHub returned an unexpected answer (${response.status}).`);
  }
}

async function toBase64(photo: Blob): Promise<string> {
  let binary = '';
  for (const byte of new Uint8Array(await photo.arrayBuffer())) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export class GitHubStore {
  readonly #settings: RepoSettings;
  readonly #fetch: typeof fetch;
  #branch: string | undefined;

  constructor(settings: RepoSettings, fetcher: typeof fetch = (input, init) => fetch(input, init)) {
    this.#settings = settings;
    this.#fetch = fetcher;
  }

  async #send(path: string, { method = 'GET', body, raw = false }: RequestOptions = {}): Promise<Response> {
    const { owner, repo, token } = this.#settings;
    const url = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${path}`;
    try {
      return await this.#fetch(url, {
        method,
        headers: {
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        // GitHub lets browsers reuse answers for a minute, which would hide a recent save.
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GitHubError('offline', 'GitHub could not be reached. Check your connection and try again.');
    }
  }

  async #json<T>(path: string, options?: RequestOptions): Promise<T> {
    const response = await this.#send(path, options);
    if (!response.ok) throw describeFailure(response);
    return (await response.json()) as T;
  }

  async #findBranch(): Promise<string> {
    if (this.#branch !== undefined) return this.#branch;
    const repo = await this.#json<{ default_branch: string; private: boolean }>('');
    if (!repo.private) {
      throw new GitHubError('public-repo', 'This repo is public. Make it private before storing family data in it.');
    }
    this.#branch = repo.default_branch;
    return this.#branch;
  }

  async #latestCommit(): Promise<string> {
    const branch = encodeURIComponent(await this.#findBranch());
    const response = await this.#send(`/git/ref/heads/${branch}`);
    if (response.status === 404 || response.status === 409) {
      throw new GitHubError('empty-repo', 'The data repo is empty. Add a README on GitHub, then try again.');
    }
    if (!response.ok) throw describeFailure(response);
    const ref = (await response.json()) as { object: { sha: string } };
    return ref.object.sha;
  }

  async #readAt(commit: string, path: string): Promise<Snapshot> {
    const response = await this.#send(contentsPath(path, commit), { raw: true });
    if (response.status === 404) return { commit };
    if (!response.ok) throw describeFailure(response);
    return { commit, text: await response.text() };
  }

  /** Paths of every tree in the repo. */
  async listTrees(): Promise<string[]> {
    type Entries = { name: string; type: string }[];
    const commit = await this.#latestCommit();
    const top = await this.#json<Entries>(`/contents?ref=${commit}`);
    const hasMain = top.some(({ name, type }) => name === MAIN_TREE && type === 'file');
    const hasFolder = top.some(({ name, type }) => name === TREE_FOLDER && type === 'dir');
    const others = hasFolder ? await this.#json<Entries>(contentsPath(TREE_FOLDER, commit)) : [];
    return [
      ...(hasMain ? [MAIN_TREE] : []),
      ...others
        .filter(({ name, type }) => type === 'file' && isTreeFile(name))
        .map(({ name }) => `${TREE_FOLDER}/${name}`),
    ];
  }

  async load(path = MAIN_TREE): Promise<Snapshot> {
    return this.#readAt(await this.#latestCommit(), path);
  }

  async loadPhoto(path: string, commit: string): Promise<Blob> {
    const response = await this.#send(contentsPath(path, commit), { raw: true });
    if (!response.ok) throw describeFailure(response);
    return new Blob([await response.arrayBuffer()], { type: 'image/jpeg' });
  }

  async #upload({ path, photo }: NewPhoto): Promise<FileChange> {
    const { sha } = await this.#json<{ sha: string }>('/git/blobs', {
      method: 'POST',
      body: { content: await toBase64(photo), encoding: 'base64' },
    });
    return fileChange(path, { sha });
  }

  /**
   * Adds one commit on top of `parent`, and returns its id.
   * GitHub moves the branch only if nothing was committed in between. If something was, this
   * returns undefined and the caller must look at the new state before trying again.
   */
  async #commit(parent: string, message: string, changes: FileChange[]): Promise<string | undefined> {
    const { tree } = await this.#json<{ tree: { sha: string } }>(`/git/commits/${parent}`);
    const newTree = await this.#json<{ sha: string }>('/git/trees', {
      method: 'POST',
      body: { base_tree: tree.sha, tree: changes },
    });
    const commit = await this.#json<{ sha: string }>('/git/commits', {
      method: 'POST',
      body: { message, tree: newTree.sha, parents: [parent] },
    });
    const branch = encodeURIComponent(await this.#findBranch());
    const moved = await this.#send(`/git/refs/heads/${branch}`, {
      method: 'PATCH',
      body: { sha: commit.sha, force: false },
    });
    if (moved.ok) return commit.sha;
    if (moved.status === 409 || moved.status === 422) return undefined;
    throw describeFailure(moved);
  }

  /**
   * Saves one tree and any new photos as one commit on top of `base`, never overwriting other work.
   * Commits that leave this tree's file alone, such as a save of another tree, are not conflicts.
   */
  async save(
    base: Snapshot,
    text: string,
    message: string,
    photos: NewPhoto[] = [],
    path = MAIN_TREE,
  ): Promise<Snapshot> {
    let uploads: FileChange[] | undefined;
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      const parent = await this.#latestCommit();
      if (parent !== base.commit) {
        const latest = await this.#readAt(parent, path);
        // An earlier save may have worked even though its answer never arrived.
        if (latest.text === text) return latest;
        if (latest.text !== base.text) throw new ConflictError();
      }
      if (!uploads) {
        uploads = [];
        for (const photo of photos) uploads.push(await this.#upload(photo));
      }
      const commit = await this.#commit(parent, message, [fileChange(path, { content: text }), ...uploads]);
      if (commit !== undefined) return { commit, text };
    }
    throw new ConflictError();
  }

  /** Moves a saved tree to another path in one commit, if neither path changed since `base`. */
  async rename(from: string, to: string, base: Snapshot, message: string): Promise<Snapshot> {
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      const parent = await this.#latestCommit();
      const [current, target] = [await this.#readAt(parent, from), await this.#readAt(parent, to)];
      // An earlier attempt may have worked even though its answer never arrived.
      if (current.text === undefined && target.text !== undefined && target.text === base.text) return target;
      if (target.text !== undefined) throw new GitHubError('name-taken', 'Another tree already has this name.');
      if (current.text === undefined || current.text !== base.text) throw new ConflictError();
      const commit = await this.#commit(parent, message, [
        fileChange(to, { content: current.text }),
        fileChange(from, { sha: null }),
      ]);
      if (commit !== undefined) return { commit, text: current.text };
    }
    throw new ConflictError();
  }
}
