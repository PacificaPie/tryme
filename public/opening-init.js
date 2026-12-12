// Reserve the Feed header on deep links. Keep the root neutral during auth
// so a signed-in visit never paints the visitor page (or vice versa).
(() => {
  const root = document.documentElement;
  function markRoute() {
    const path = location.hash.slice(1).split('?')[0] || '/';
    root.classList.toggle('feed-route', ['/','/feed','/discover'].includes(path));
    if (path !== '/' && path !== '/intro') root.classList.remove('home-pending');
  }
  if (['', '#/', '#/intro'].includes(location.hash)) {
    root.classList.add('home-pending');
    // Never cover the site's retry controls if a module or auth request stalls.
    window.setTimeout(() => root.classList.remove('home-pending'), 6000);
  }
  markRoute();
  window.addEventListener('hashchange', markRoute);
})();
