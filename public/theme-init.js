// Run before styles paint. The site has one appearance: dark.
(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.style.colorScheme = 'dark';
})();
