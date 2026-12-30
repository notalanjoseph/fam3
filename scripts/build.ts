import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawLoadingTree } from './loading-tree.ts';
import { drawOrnaments } from './ornaments.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = `${root}dist`;

/** Browser module names, and the package files that provide them. */
const VENDOR = {
  preact: 'dist/preact.mjs',
  'preact/hooks': 'hooks/dist/hooks.mjs',
  'preact/jsx-runtime': 'jsx-runtime/dist/jsxRuntime.mjs',
};

await rm(dist, { recursive: true, force: true });
execFileSync(process.execPath, [`${root}node_modules/typescript/bin/tsc`, '-p', `${root}tsconfig.build.json`], {
  stdio: 'inherit',
});
await cp(`${root}static`, dist, { recursive: true });
await drawOrnaments(`${dist}/rococo`);
await writeFile(`${dist}/loading-tree.svg`, drawLoadingTree());
await mkdir(`${dist}/vendor`);

const imports: Record<string, string> = {};
for (const [name, file] of Object.entries(VENDOR)) {
  const target = `vendor/${name.replace('/', '-')}.js`;
  const code = await readFile(`${root}node_modules/preact/${file}`, 'utf8');
  // The source maps are not published, so the reference to them would only cause a missing file.
  await writeFile(`${dist}/${target}`, code.replace(/^\/\/# sourceMappingURL=.*$/m, ''));
  imports[name] = `./${target}`;
}
await cp(`${root}node_modules/preact/LICENSE`, `${dist}/vendor/preact-LICENSE.txt`);

// The security policy allows this one inline script by its hash.
const importMap = JSON.stringify({ imports });
const hash = createHash('sha256').update(importMap).digest('base64');
const page = await readFile(`${dist}/index.html`, 'utf8');
await writeFile(
  `${dist}/index.html`,
  page.replace('__IMPORT_MAP_HASH__', `sha256-${hash}`).replace('__IMPORT_MAP__', importMap),
);
// The offline copy covers every published file except the worker that keeps it.
const files: Record<string, string> = {};
const entries = await readdir(dist, { recursive: true, withFileTypes: true });
const paths = entries
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .filter((path) => path !== 'sw.js')
  .sort();
for (const path of paths) {
  const content = await readFile(`${dist}/${path}`);
  files[path] = `sha256-${createHash('sha256').update(content).digest('base64')}`;
}
const list = JSON.stringify(files);
const version = createHash('sha256').update(list).digest('hex').slice(0, 16);
const worker = await readFile(`${dist}/sw.js`, 'utf8');
await writeFile(`${dist}/sw.js`, worker.replace('__VERSION__', version).replace('__FILES__', list));
console.log('Built dist/');
