// Runs before the page is drawn, so that it never flashes in the wrong theme.
// The rest of the app reads the theme from the attribute set here.
let saved;
try {
  saved = localStorage.getItem('fam3.theme');
} catch {
  // Without storage, the default theme is used.
}
document.documentElement.dataset.theme = saved === 'classic' ? 'classic' : 'rococo';
