import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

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
console.log('Built dist/');
