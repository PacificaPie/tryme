// The site has one appearance: dark. The product owner chose to keep a single version (2026-12-04); before
// that the page followed the system, or a choice saved under funtrack.theme. That saved choice is no longer
// read, and nothing on any page changes the appearance.
export const THEME = 'dark';

export function applyTheme(root = globalThis.document?.documentElement) {
  if (root) { root.dataset.theme = THEME; root.style.colorScheme = THEME; }
  return THEME;
}

applyTheme();
