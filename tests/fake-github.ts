interface FakeCommit {
  parent?: string;
  files: Record<string, string>;
}

/** An in-memory stand-in for the parts of GitHub's API that the app uses. */
export class FakeGitHub {
  readonly token = 'test-token';
  isPrivate = true;
  canWrite = true;
  offline = false;
  requests: { method: string; path: string; cache: RequestCache | undefined }[] = [];
  /** Runs once, just before the branch moves, to imitate another device saving. */
  beforeMove: (() => void) | undefined;
  /** Moves the branch but loses the answer, once. */
  dropNextMove = false;
  #commits = new Map<string, FakeCommit>();
  #trees = new Map<string, Record<string, string>>();
  #blobs = new Map<string, string>();
  #head: string | undefined;
  #counter = 0;

  constructor(files: Record<string, string> | undefined = { 'README.md': 'hello' }) {
    if (files) this.commit(files);
  }

  get files(): Record<string, string> {
    return this.#head === undefined ? {} : this.#commits.get(this.#head)!.files;
  }

  get commitCount(): number {
    let count = 0;
    for (let at = this.#head; at !== undefined; at = this.#commits.get(at)!.parent) count += 1;
    return count;
  }

  #id(prefix: string): string {
    this.#counter += 1;
    return `${prefix}${this.#counter}`;
  }

  #addCommit(files: Record<string, string>, parent: string | undefined): string {
    const id = this.#id('commit');
    this.#commits.set(id, { files, ...(parent !== undefined && { parent }) });
    return id;
  }

  /** Commits directly, as another device or the GitHub website would. */
  commit(files: Record<string, string>): void {
    this.#head = this.#addCommit({ ...this.files, ...files }, this.#head);
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    this.requests.push({ method, path: url.pathname, cache: init.cache });
    if (this.offline) throw new TypeError('Failed to fetch');
    const { status, body } = this.#answer(url, method, init);
    const answer = body instanceof Uint8Array || typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(answer as BodyInit, { status });
  };

  #answer(url: URL, method: string, init: RequestInit): { status: number; body: unknown } {
    const fail = (status: number) => ({ status, body: { message: 'failed' } });
    if (new Headers(init.headers).get('Authorization') !== `Bearer ${this.token}`) return fail(401);
    const path = decodeURIComponent(url.pathname).replace('/repos/someone/fam3-data', '');
    if (path === url.pathname) return fail(404);
    if (method !== 'GET' && !this.canWrite) return fail(403);
    const sent = init.body === undefined ? {} : JSON.parse(String(init.body));

    if (path === '') return { status: 200, body: { default_branch: 'main', private: this.isPrivate } };
    if (this.#head === undefined) return fail(409);
    if (path === '/git/ref/heads/main') return { status: 200, body: { object: { sha: this.#head } } };
    const filesAt = this.#commits.get(url.searchParams.get('ref') ?? '')?.files ?? {};
    if (path === '/contents' || path === '/contents/trees') {
      const folder = path === '/contents' ? '' : 'trees/';
      const names = Object.keys(filesAt).filter((name) => name.startsWith(folder)).map((name) => name.slice(folder.length));
      const entries = new Map(names.map((name) => [name.split('/')[0], name.includes('/') ? 'dir' : 'file']));
      if (folder !== '' && names.length === 0) return fail(404);
      return { status: 200, body: [...entries].map(([name, type]) => ({ name, type })) };
    }
    if (path.startsWith('/contents/') && path.endsWith('.json')) {
      const text = filesAt[path.replace('/contents/', '')];
      return text === undefined ? fail(404) : { status: 200, body: text };
    }
    if (path.startsWith('/contents/photos/')) {
      const file = filesAt[path.replace('/contents/', '')];
      if (file === undefined) return fail(404);
      return { status: 200, body: Uint8Array.from(atob(file), (character) => character.charCodeAt(0)) };
    }
    if (method === 'POST' && path === '/git/blobs') {
      const id = this.#id('blob');
      this.#blobs.set(id, sent.content);
      return { status: 201, body: { sha: id } };
    }
    if (method === 'GET' && path.startsWith('/git/commits/')) {
      const commit = path.replace('/git/commits/', '');
      return { status: 200, body: { tree: { sha: `tree-of-${commit}` } } };
    }
    if (method === 'POST' && path === '/git/trees') {
      const files = { ...this.#commits.get(sent.base_tree.replace('tree-of-', ''))!.files };
      for (const { path: name, content, sha } of sent.tree) {
        if (sha === null) delete files[name];
        else files[name] = content ?? this.#blobs.get(sha)!;
      }
      const id = this.#id('tree');
      this.#trees.set(id, files);
      return { status: 201, body: { sha: id } };
    }
    if (method === 'POST' && path === '/git/commits') {
      return { status: 201, body: { sha: this.#addCommit(this.#trees.get(sent.tree)!, sent.parents[0]) } };
    }
    if (method === 'PATCH' && path === '/git/refs/heads/main') {
      this.beforeMove?.();
      this.beforeMove = undefined;
      if (this.#commits.get(sent.sha)!.parent !== this.#head) return fail(422);
      this.#head = sent.sha as string;
      if (this.dropNextMove) {
        this.dropNextMove = false;
        throw new TypeError('Failed to fetch');
      }
      return { status: 200, body: {} };
    }
    return fail(404);
  }
}
