// Decide before canonicalPath turns every home alias into /feed.
// Search, category, following, shared links and login returns retain their destination.
export function isIntroRoute(raw, signedIn) {
  return raw === '/intro' || (raw === '/' && !signedIn);
}

// Viewing the page counts even when reduced motion suppresses the film.
// Keep this separate from the film's retry marker and desktop replay rules.
const phoneSeen = 'tryme.phone.intro.seen.v1';
let viewed = false;
export function phoneIntroSeen(win = window) {
  if (viewed) return true;
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const store = win[name];
      if (store.getItem(phoneSeen) === '1' || store.getItem('tryme.opening.seen.v1') === '1') return true;
    } catch { /* Storage can be restricted. */ }
  }
  return false;
}

export function markPhoneIntroSeen(win = window) {
  viewed = true;
  for (const name of ['localStorage', 'sessionStorage']) {
    try { win[name].setItem(phoneSeen, '1'); return; } catch { /* Fall back to session or memory. */ }
  }
}
