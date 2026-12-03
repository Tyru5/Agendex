// Applies the saved theme before first paint. Loaded as a classic, blocking
// script from index.html; kept out of the HTML so the CSP needs no inline script.
(() => {
  var LIGHT = {
    light: 1,
    'github-light': 1,
    'catppuccin-latte': 1,
    'solarized-light': 1,
    'gruvbox-light': 1,
    'rose-pine-dawn': 1,
  };
  var DARK = {
    dark: 1,
    'tokyo-night': 1,
    'catppuccin-mocha': 1,
    dracula: 1,
    'one-dark': 1,
    nord: 1,
    'gruvbox-dark': 1,
    'solarized-dark': 1,
    'rose-pine': 1,
    monokai: 1,
  };
  var t = 'system';
  try {
    t = localStorage.getItem('agendex.theme') || 'system';
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  var id;
  var mode;
  if (Object.prototype.hasOwnProperty.call(LIGHT, t)) {
    id = t;
    mode = 'light';
  } else if (Object.prototype.hasOwnProperty.call(DARK, t)) {
    id = t;
    mode = 'dark';
  } else {
    mode = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    id = mode;
  }
  var root = document.documentElement;
  root.classList.add(mode);
  root.dataset.theme = id;
})();
