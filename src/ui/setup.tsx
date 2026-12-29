import { useState } from 'preact/hooks';
import type { Session } from '../storage/session.ts';

/** On GitHub Pages the address already contains the account name. */
function guessOwner(): string {
  return /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1] ?? '';
}

export function Setup({ session }: { session: Session }) {
  const [owner, setOwner] = useState(guessOwner);
  const [repo, setRepo] = useState('fam3-data');
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const connect = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await session.connect({ owner: owner.trim(), repo: repo.trim(), token: token.trim() });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong.');
      setBusy(false);
    }
  };

  return (
    <main class="centred">
      <form class="box" onSubmit={connect}>
        <h1>Family tree</h1>
        <p>Connect this device to your private data repo.</p>
        <div class="field">
          <label for="owner">GitHub username</label>
          <input id="owner" required autocomplete="off" autocapitalize="none" value={owner} onInput={(e) => setOwner(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for="repo">Data repo</label>
          <input id="repo" required autocomplete="off" autocapitalize="none" value={repo} onInput={(e) => setRepo(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for="token">Access token</label>
          <input id="token" type="password" required autocomplete="off" value={token} onInput={(e) => setToken(e.currentTarget.value)} />
        </div>
        <p class="muted">The token is stored in this browser and sent only to GitHub. Do not use a shared device.</p>
        {problem && <p class="error" role="alert">{problem}</p>}
        <button class="primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
      </form>
    </main>
  );
}
