// Keeps a complete copy of one version of the app, so that it opens without a connection.
// The build fills in the version and the hash of each file. Family data never passes through here.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const PREFIX = 'fam3-app-';
const CACHE = PREFIX + VERSION;

const addressOf = (file) => new URL(file, self.registration.scope).href;
const KNOWN = new Set(Object.keys(FILES).map(addressOf));

async function install() {
  const cache = await caches.open(CACHE);
  await Promise.all(
    Object.entries(FILES).map(async ([file, integrity]) => {
      // The hash check stops files from two versions being mixed while a new one is published.
      const response = await fetch(addressOf(file), { cache: 'reload', integrity });
      if (!response.ok) throw new Error(`Could not fetch ${file}`);
      await cache.put(addressOf(file), response);
    }),
  );
  await self.skipWaiting();
}

async function activate() {
  // Other sites on the same address may have caches too, so only this app's old ones are removed.
  const names = await caches.keys();
  await Promise.all(
    names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name)),
  );
  await self.clients.claim();
}

async function answer(request, address) {
  const cache = await caches.open(CACHE);
  return (await cache.match(address)) ?? fetch(request);
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(activate()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const page = url.origin + url.pathname;
  const address = page === self.registration.scope ? addressOf('index.html') : page;
  if (KNOWN.has(address)) event.respondWith(answer(request, address));
});
