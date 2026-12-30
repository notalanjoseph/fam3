// Runs before the page is drawn, so that it never flashes in the wrong theme.
// The rest of the app reads the theme from the attribute set here.
let saved;
try {
  saved = localStorage.getItem('fam3.theme');
  // Classic was the earlier name for light and dark together, chosen by the device.
  if (saved === 'classic') {
    saved = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    localStorage.setItem('fam3.theme', saved);
  }
} catch {
  // Without storage, the default theme is used.
}
document.documentElement.dataset.theme = saved === 'light' || saved === 'dark' ? saved : 'rococo';
