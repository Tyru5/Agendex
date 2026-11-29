// Applies the saved theme before first paint. Loaded as a classic, blocking
// script from index.html; kept out of the HTML so the CSP needs no inline script.
(() => {
  var t = localStorage.getItem('agendex.theme') || 'system';
  var d =
    t === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : t;
  document.documentElement.classList.add(d);
})();
