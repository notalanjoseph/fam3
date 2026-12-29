export interface RepoSettings {
  owner: string;
  repo: string;
  token: string;
}

/** The family file as it was at one commit. `text` is undefined until the first save. */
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

/** The family file changed after it was loaded, so saving would overwrite someone's work. */
export class ConflictError extends Error {
  constructor() {
    super('The family tree was changed on another device after you opened it.');
    this.name = 'ConflictError';
  }
}

const API = 'https://api.github.com';
const FAMILY_FILE = 'family.json';
const TIMEOUT_MS = 30_000;
const SAVE_ATTEMPTS = 3;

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

  async #readAt(commit: string): Promise<Snapshot> {
    const response = await this.#send(`/contents/${FAMILY_FILE}?ref=${commit}`, { raw: true });
    if (response.status === 404) return { commit };
    if (!response.ok) throw describeFailure(response);
    return { commit, text: await response.text() };
  }

  async load(): Promise<Snapshot> {
    return this.#readAt(await this.#latestCommit());
  }

  async loadPhoto(path: string, commit: string): Promise<Blob> {
    const response = await this.#send(`/contents/${path}?ref=${commit}`, { raw: true });
    if (!response.ok) throw describeFailure(response);
    return new Blob([await response.arrayBuffer()], { type: 'image/jpeg' });
  }

  async #upload({ path, photo }: NewPhoto) {
    const { sha } = await this.#json<{ sha: string }>('/git/blobs', {
      method: 'POST',
      body: { content: await toBase64(photo), encoding: 'base64' },
    });
    return { path, mode: '100644', type: 'blob', sha };
  }

  /**
   * Saves the family file and any new photos as one commit on top of `base`.
   *
   * GitHub moves the branch only if nothing was committed in between, so work is never overwritten.
   * Commits that leave the family file alone, such as a README edit, are not conflicts.
   */
  async save(base: Snapshot, text: string, message: string, photos: NewPhoto[] = []): Promise<Snapshot> {
    let uploads: object[] | undefined;
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      const parent = await this.#latestCommit();
      if (parent !== base.commit) {
        const latest = await this.#readAt(parent);
        // An earlier save may have worked even though its answer never arrived.
        if (latest.text === text) return latest;
        if (latest.text !== base.text) throw new ConflictError();
      }

      const { tree } = await this.#json<{ tree: { sha: string } }>(`/git/commits/${parent}`);
      if (!uploads) {
        uploads = [];
        for (const photo of photos) uploads.push(await this.#upload(photo));
      }
      const newTree = await this.#json<{ sha: string }>('/git/trees', {
        method: 'POST',
        body: {
          base_tree: tree.sha,
          tree: [{ path: FAMILY_FILE, mode: '100644', type: 'blob', content: text }, ...uploads],
        },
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
      if (moved.ok) return { commit: commit.sha, text };
      // The branch moved while the commit was being made, so look at it again.
      if (moved.status !== 409 && moved.status !== 422) throw describeFailure(moved);
    }
    throw new ConflictError();
  }
}
