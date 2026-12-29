import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addPerson, createPerson, updatePerson } from '../src/model/edits.ts';
import { parseTree, serialiseTree } from '../src/model/serialise.ts';
import { ConflictError, GitHubError, GitHubStore } from '../src/storage/github.ts';
import type { GitHubFailure } from '../src/storage/github.ts';
import { draftKey, Session } from '../src/storage/session.ts';
import type { PhotoCache } from '../src/storage/photo-cache.ts';
import type { KeyValueStorage } from '../src/storage/session.ts';
import { MAIN_TREE, treeNameProblem, treePath } from '../src/storage/tree-files.ts';
import { TreeBuilder } from './builder.ts';
import { FakeGitHub } from './fake-github.ts';

const SETTINGS = { owner: 'someone', repo: 'fam3-data', token: 'test-token' };
const familyText = (names: string) => serialiseTree(new TreeBuilder().people(names).tree);

class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  full = false;
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new Error('QuotaExceededError');
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

class MemoryPhotos implements PhotoCache {
  readonly photos = new Map<string, Blob>();
  async get(path: string): Promise<Blob | undefined> {
    return this.photos.get(path);
  }
  async set(path: string, photo: Blob): Promise<void> {
    this.photos.set(path, photo);
  }
  async clear(): Promise<void> {
    this.photos.clear();
  }
}

describe('GitHub store', () => {
  const open = (github: FakeGitHub, settings = SETTINGS) => new GitHubStore(settings, github.fetch);
  const failsWith = (failure: GitHubFailure) => (error: unknown) =>
    error instanceof GitHubError && error.failure === failure;

  it('saves into a new repo and keeps its other files', async () => {
    const github = new FakeGitHub();
    const store = open(github);
    const base = await store.load();
    assert.equal(base.text, undefined);
    const saved = await store.save(base, 'one', 'First');
    assert.deepEqual(await store.load(), saved);
    assert.deepEqual(github.files, { 'README.md': 'hello', 'family.json': 'one' });
    assert.equal(github.commitCount, 2);
  });

  it('never accepts a cached answer', async () => {
    const github = new FakeGitHub();
    await open(github).load();
    assert.ok(github.requests.every(({ cache }) => cache === 'no-store'));
  });

  it('refuses to overwrite a change from another device', async () => {
    const github = new FakeGitHub({ 'family.json': 'one' });
    const store = open(github);
    const base = await store.load();
    github.commit({ 'family.json': 'theirs' });
    await assert.rejects(store.save(base, 'mine', 'Save'), ConflictError);
    assert.equal(github.files['family.json'], 'theirs');
  });

  it('refuses even when the other change lands midway through saving', async () => {
    const github = new FakeGitHub({ 'family.json': 'one' });
    const store = open(github);
    const base = await store.load();
    github.beforeMove = () => github.commit({ 'family.json': 'theirs' });
    await assert.rejects(store.save(base, 'mine', 'Save'), ConflictError);
    assert.equal(github.files['family.json'], 'theirs');
  });

  it('saves on top of commits that left the family file alone', async () => {
    const github = new FakeGitHub({ 'family.json': 'one' });
    const store = open(github);
    const base = await store.load();
    github.commit({ 'README.md': 'edited' });
    github.beforeMove = () => github.commit({ 'notes.txt': 'new' });
    await store.save(base, 'mine', 'Save');
    assert.deepEqual(github.files, { 'family.json': 'mine', 'README.md': 'edited', 'notes.txt': 'new' });
  });

  it('recognises a save whose answer was lost', async () => {
    const github = new FakeGitHub({ 'family.json': 'one' });
    const store = open(github);
    const base = await store.load();
    github.dropNextMove = true;
    await assert.rejects(store.save(base, 'mine', 'Save'), failsWith('offline'));
    await store.save(base, 'mine', 'Save');
    assert.equal(github.commitCount, 2);
  });

  it('explains each kind of failure', async () => {
    const github = new FakeGitHub();
    await assert.rejects(open(github, { ...SETTINGS, token: 'wrong' }).load(), failsWith('bad-token'));
    await assert.rejects(open(github, { ...SETTINGS, repo: 'other' }).load(), failsWith('not-found'));
    const empty = new FakeGitHub();
    empty.fetch = async (input, init) =>
      String(input).includes('/git/ref/')
        ? new Response('{}', { status: 409 })
        : new FakeGitHub().fetch(input, init);
    await assert.rejects(open(empty).load(), failsWith('empty-repo'));
    const base = await open(github).load();
    github.canWrite = false;
    await assert.rejects(open(github).save(base, 'x', 'Save'), failsWith('not-allowed'));
    github.isPrivate = false;
    await assert.rejects(open(github).load(), failsWith('public-repo'));
    github.offline = true;
    await assert.rejects(open(github).load(), failsWith('offline'));
    const limited = async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
    await assert.rejects(new GitHubStore(SETTINGS, limited).load(), failsWith('rate-limited'));
  });
});

describe('session', () => {
  const setUp = (github = new FakeGitHub({ 'family.json': familyText('Ada') }), storage = new MemoryStorage(), photos = new MemoryPhotos()) => ({
    github,
    storage,
    photos,
    session: new Session(storage, (settings) => new GitHubStore(settings, github.fetch), photos),
  });
  const names = (session: Session) => session.state.tree.people.map((person) => person.displayName).sort();
  const add = (session: Session, name: string) =>
    session.apply(addPerson(session.state.tree, createPerson(name)));

  it('asks for settings first and remembers only working ones', async () => {
    const { session, storage } = setUp();
    await session.start();
    assert.equal(session.state.phase, 'setup');
    await assert.rejects(session.connect({ ...SETTINGS, token: 'wrong' }), GitHubError);
    assert.equal(storage.items.size, 0);
    await session.connect(SETTINGS);
    assert.deepEqual(names(session), ['Ada']);
    assert.equal(session.state.unsaved, false);
  });

  it('undoes, redoes and notices when nothing is left to save', async () => {
    const { session, storage } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Ben');
    add(session, 'Cas');
    session.undo();
    assert.deepEqual(names(session), ['Ada', 'Ben']);
    session.redo();
    assert.deepEqual(names(session), ['Ada', 'Ben', 'Cas']);
    session.undo();
    session.undo();
    assert.equal(session.state.unsaved, false);
    assert.equal(storage.items.has(draftKey(SETTINGS)), false);
    assert.equal(session.state.canUndo, false);
  });

  it('blocks impossible edits', async () => {
    const { session } = setUp();
    await session.connect(SETTINGS);
    assert.deepEqual(add(session, ' ').map((issue) => issue.code), ['missing-name']);
    assert.equal(session.state.unsaved, false);
  });

  it('restores a draft after the browser closes, then saves it', async () => {
    const { github, session, storage } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Ben');
    const next = setUp(github, storage).session;
    await next.start();
    assert.deepEqual(names(next), ['Ada', 'Ben']);
    assert.equal(next.state.unsaved, true);
    await next.save();
    assert.equal(next.state.unsaved, false);
    assert.equal(storage.items.has(draftKey(SETTINGS)), false);
    assert.equal(parseTree(github.files['family.json']!).people.length, 2);
  });

  it('keeps the draft on a conflict until told to discard it', async () => {
    const { github, session, storage } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Mine');
    github.commit({ 'family.json': familyText('Ada Theirs') });
    await session.save();
    assert.equal(session.state.conflict, true);
    assert.deepEqual(names(session), ['Ada', 'Mine']);

    const next = setUp(github, storage).session;
    await next.start();
    assert.equal(next.state.conflict, true);
    assert.deepEqual(names(next), ['Ada', 'Mine']);
    next.keepEditing();
    await next.save();
    assert.equal(next.state.conflict, true);
    await next.reload({ discardDraft: true });
    assert.deepEqual(names(next), ['Ada', 'Theirs']);
    assert.equal(next.state.unsaved, false);
  });

  it('opens a draft without a connection, and keeps it when loading fails', async () => {
    const { github, session, storage } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Ben');
    github.offline = true;
    const next = setUp(github, storage).session;
    await next.start();
    assert.deepEqual(names(next), ['Ada', 'Ben']);
    await next.reload({ discardDraft: true });
    assert.equal(storage.items.has(draftKey(SETTINGS)), true);
  });

  it('opens the last copy without a connection, and saves edits to it later', async () => {
    const { github, session, storage } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Ben');
    await session.save();
    github.offline = true;
    const next = setUp(github, storage).session;
    await next.start();
    assert.equal(next.state.phase, 'ready');
    assert.match(next.state.problem ?? '', /offline/);
    assert.deepEqual(names(next), ['Ada', 'Ben']);
    add(next, 'Cas');
    await next.save();
    assert.equal(next.state.unsaved, true);
    github.offline = false;
    await next.save();
    assert.equal(next.state.unsaved, false);
    assert.equal(parseTree(github.files['family.json']!).people.length, 3);
  });

  it('keeps edits made while a save is running', async () => {
    const { github, session } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Ben');
    const saving = session.save();
    add(session, 'Late');
    await saving;
    assert.equal(parseTree(github.files['family.json']!).people.length, 2);
    assert.deepEqual(names(session), ['Ada', 'Ben', 'Late']);
    assert.equal(session.state.unsaved, true);
    await session.save();
    assert.equal(parseTree(github.files['family.json']!).people.length, 3);
  });

  it('never opens or replaces a file it cannot read', async () => {
    const { github, session } = setUp(new FakeGitHub({ 'family.json': '{"formatVersion": 99}' }));
    await session.connect(SETTINGS);
    assert.equal(session.state.phase, 'failed');
    await session.save();
    assert.equal(github.files['family.json'], '{"formatVersion": 99}');
  });

  it('warns when the device cannot store the draft', async () => {
    const { session, storage } = setUp();
    await session.connect(SETTINGS);
    storage.full = true;
    add(session, 'Ben');
    assert.match(session.state.problem ?? '', /could not store/);
    assert.deepEqual(names(session), ['Ada', 'Ben']);
  });

  it('saves new photos with the tree, and reads them on another device', async () => {
    const { github, session, storage, photos } = setUp();
    await session.connect(SETTINGS);
    const bytes = new Uint8Array([255, 216, 0, 128, 255]);
    const photo = await session.addPhoto(new Blob([bytes]));
    session.apply(updatePerson(session.state.tree, 'Ada', { photo }));

    // The draft photo survives closing the browser.
    const reopened = setUp(github, storage, photos).session;
    await reopened.start();
    const commits = github.commitCount;
    await reopened.save();
    assert.equal(github.commitCount, commits + 1);
    assert.equal(reopened.state.unsaved, false);

    const other = setUp(github);
    await other.session.connect(SETTINGS);
    const url = await other.session.photoUrl(photo);
    assert.deepEqual(new Uint8Array(await (await fetch(url!)).arrayBuffer()), bytes);

    // Later saves do not upload it again.
    github.requests = [];
    add(other.session, 'Ben');
    await other.session.save();
    assert.equal(github.requests.some(({ path }) => path.endsWith('/git/blobs')), false);
    assert.equal(other.session.state.unsaved, false);
  });

  it('explains when a draft photo has gone missing, without saving', async () => {
    const { github, session, photos } = setUp();
    await session.connect(SETTINGS);
    const photo = await session.addPhoto(new Blob(['x']));
    session.apply(updatePerson(session.state.tree, 'Ada', { photo }));
    photos.photos.clear();
    await session.save();
    assert.match(session.state.problem ?? '', /photo of Ada/);
    assert.equal(github.commitCount, 1);
    assert.equal(session.state.unsaved, true);
    assert.equal(await session.photoUrl(photo), undefined);
  });

  it('forgets the token and draft when disconnected', async () => {
    const { session, storage } = setUp();
    await session.connect(SETTINGS);
    add(session, 'Ben');
    session.disconnect();
    assert.equal(storage.items.size, 0);
    assert.equal(session.state.phase, 'setup');
  });

  describe('with several trees', () => {
    const NEIGHBOURS = 'trees/Neighbours.json';
    const two = () => setUp(new FakeGitHub({ 'family.json': familyText('Ada'), [NEIGHBOURS]: familyText('Nell') }));

    it('creates a tree beside the first one, and reopens it next time', async () => {
      const { github, session, storage } = setUp();
      await session.connect(SETTINGS);
      const before = github.files['family.json'];
      assert.equal(session.createTree('Neighbours & Co'), undefined);
      assert.deepEqual(names(session), []);
      add(session, 'Nell');
      await session.save();
      assert.equal(github.files['family.json'], before);
      assert.equal(parseTree(github.files['trees/Neighbours & Co.json']!).people.length, 1);

      const next = setUp(github, storage).session;
      await next.start();
      assert.equal(next.state.path, 'trees/Neighbours & Co.json');
      assert.deepEqual(names(next), ['Nell']);
      assert.deepEqual(next.state.trees, [MAIN_TREE, 'trees/Neighbours & Co.json']);
    });

    it('keeps drafts and undo separate when switching', async () => {
      const { github, session } = two();
      await session.connect(SETTINGS);
      add(session, 'Ben');
      await session.openTree(NEIGHBOURS);
      assert.deepEqual(names(session), ['Nell']);
      assert.equal(session.state.unsaved, false);
      assert.equal(session.state.canUndo, false);
      assert.equal(session.hasDraft(MAIN_TREE), true);
      add(session, 'Olga');
      await session.save();
      assert.equal(parseTree(github.files['family.json']!).people.length, 1);

      await session.openTree(MAIN_TREE);
      assert.equal(session.state.conflict, false);
      assert.deepEqual(names(session), ['Ada', 'Ben']);
      session.undo();
      assert.deepEqual(names(session), ['Ada']);
      session.redo();
      await session.save();
      assert.equal(parseTree(github.files['family.json']!).people.length, 2);
      assert.equal(parseTree(github.files[NEIGHBOURS]!).people.length, 2);
    });

    it('only reports a conflict for the tree that changed', async () => {
      const { github, session } = two();
      await session.connect(SETTINGS);
      add(session, 'Ben');
      github.commit({ [NEIGHBOURS]: familyText('Nell Olga') });
      await session.save();
      assert.equal(session.state.conflict, false);
      assert.equal(session.createTree('Shared'), undefined);
      add(session, 'Mine');
      github.commit({ 'trees/Shared.json': familyText('Theirs') });
      await session.save();
      assert.equal(session.state.conflict, true);
      assert.deepEqual(parseTree(github.files['trees/Shared.json']!).people.map(({ id }) => id), ['Theirs']);
    });

    it('keeps an unsaved new tree, but forgets one left empty', async () => {
      const { github, session, storage } = setUp();
      await session.connect(SETTINGS);
      session.createTree('Kept');
      add(session, 'Nell');
      session.createTree('Empty');
      await session.openTree(MAIN_TREE);
      assert.deepEqual(session.state.trees, [MAIN_TREE, 'trees/Kept.json']);
      const next = setUp(github, storage).session;
      await next.start();
      await next.openTree('trees/Kept.json');
      assert.deepEqual(names(next), ['Nell']);
      await next.save();
      assert.ok(github.files['trees/Kept.json']);
    });

    it('renames saved trees in one commit, and unsaved ones on the device', async () => {
      const { github, session } = two();
      await session.connect(SETTINGS);
      const text = github.files['family.json'];
      const commits = github.commitCount;
      assert.match((await session.renameTree('neighbours')) ?? '', /already/);
      assert.equal(await session.renameTree('Rowan family'), undefined);
      assert.equal(github.commitCount, commits + 1);
      assert.equal(github.files['trees/Rowan family.json'], text);
      assert.equal('family.json' in github.files, false);
      assert.equal(session.state.path, 'trees/Rowan family.json');
      add(session, 'Ben');
      assert.match((await session.renameTree('Other')) ?? '', /Save/);
      await session.save();
      assert.equal(session.state.unsaved, false);

      session.createTree('Draft');
      add(session, 'Nell');
      assert.equal(await session.renameTree('Better'), undefined);
      assert.deepEqual(names(session), ['Nell']);
      assert.equal(session.hasDraft('trees/Draft.json'), false);
      assert.equal(session.hasDraft('trees/Better.json'), true);
    });

    it('refuses to rename a tree changed elsewhere, or over a tree made elsewhere', async () => {
      const { github, session } = two();
      await session.connect(SETTINGS);
      github.commit({ 'trees/Taken.json': familyText('X') });
      assert.match((await session.renameTree('Taken')) ?? '', /already/);
      github.commit({ 'family.json': familyText('Ada Theirs') });
      assert.match((await session.renameTree('Moved')) ?? '', /another device/);
      assert.equal(session.state.saving, false);
      assert.ok(github.files['family.json']);
    });

    it('opens another tree when the last one was renamed elsewhere', async () => {
      const { github, session, storage } = two();
      await session.connect(SETTINGS);
      const other = setUp(github).session;
      await other.connect(SETTINGS);
      await other.renameTree('Renamed');
      const next = setUp(github, storage).session;
      await next.start();
      assert.equal(next.state.path, NEIGHBOURS);
      assert.deepEqual(next.state.trees, [NEIGHBOURS, 'trees/Renamed.json']);
    });

    it('can leave a tree that cannot be read', async () => {
      const { github, session } = two();
      github.commit({ [NEIGHBOURS]: 'broken' });
      await session.connect(SETTINGS);
      await session.openTree(NEIGHBOURS);
      assert.equal(session.state.phase, 'failed');
      await session.openTree(MAIN_TREE);
      assert.deepEqual(names(session), ['Ada']);
    });

    it('opens trees seen before without a connection', async () => {
      const { github, session } = two();
      await session.connect(SETTINGS);
      github.offline = true;
      await session.openTree(NEIGHBOURS);
      assert.equal(session.state.phase, 'failed');
      assert.match(session.state.problem ?? '', /no copy of "Neighbours"/);
      await session.openTree(MAIN_TREE);
      assert.deepEqual(names(session), ['Ada']);
    });

    it('does not leave a draft that only exists in memory', async () => {
      const { session, storage } = two();
      await session.connect(SETTINGS);
      storage.full = true;
      add(session, 'Ben');
      await session.openTree(NEIGHBOURS);
      assert.equal(session.state.path, MAIN_TREE);
      assert.deepEqual(names(session), ['Ada', 'Ben']);
      assert.match(session.createTree('New') ?? '', /Save/);
    });

    it('ignores a slow answer for a tree already left', async () => {
      const { github, session } = two();
      await session.connect(SETTINGS);
      const first = session.openTree(NEIGHBOURS);
      const second = session.openTree(MAIN_TREE);
      await Promise.all([first, second]);
      assert.equal(session.state.path, MAIN_TREE);
      assert.deepEqual(names(session), ['Ada']);
      assert.ok(github.files[NEIGHBOURS]);
    });

    it('removes every draft and copy when disconnected', async () => {
      const { session, storage } = two();
      await session.connect(SETTINGS);
      add(session, 'Ben');
      await session.openTree(NEIGHBOURS);
      add(session, 'Olga');
      session.disconnect();
      assert.equal(storage.items.size, 0);
    });

    it('checks names', () => {
      const refused = ['', ' ', 'a/b', '..', '.hidden', 'end.', 'what?', 'x'.repeat(61), 'family', 'NEIGHBOURS'];
      for (const name of refused) assert.ok(treeNameProblem(name, [MAIN_TREE, NEIGHBOURS]), name);
      for (const name of ['Rowan', 'അമ്മവീട്', "Mum's side"]) assert.equal(treeNameProblem(name, [MAIN_TREE]), undefined);
      assert.equal(treePath(' Rowan '), 'trees/Rowan.json');
    });
  });
});
