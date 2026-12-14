// Decide before canonicalPath turns every home alias into /feed.
// Search, category, following, shared links and login returns retain their destination.
export function isIntroRoute(raw, signedIn) {
  return raw === '/intro' || (raw === '/' && !signedIn);
}
