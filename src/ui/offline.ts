/**
 * Lets the app open without a connection, by keeping a copy of its files on the device.
 * Calls `onUpdate` when a newer version of the app has been fetched and a reload would use it.
 */
export function enableOffline(onUpdate: () => void): void {
  // Local previews must always show the latest build, so only the published site is kept.
  if (location.protocol !== 'https:' || !('serviceWorker' in navigator)) return;
  const hadVersion = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadVersion) onUpdate();
  });
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // The app still works online without it.
  });
}
