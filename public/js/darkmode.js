'use strict';

(function () {
  const btn = document.getElementById('theme-toggle');
  const root = document.documentElement;
  const THEME_KEY = 'resumify-theme';

  // Migrate legacy 'theme' key if present
  const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem('theme');
  if (saved === 'dark') {
    root.setAttribute('data-theme', 'dark');
    localStorage.setItem(THEME_KEY, 'dark');
  }

  if (btn) {
    btn.onclick = () => {
      if (root.hasAttribute('data-theme')) {
        root.removeAttribute('data-theme');
        localStorage.setItem(THEME_KEY, 'light');
        localStorage.setItem('theme', 'light');
      } else {
        root.setAttribute('data-theme', 'dark');
        localStorage.setItem(THEME_KEY, 'dark');
        localStorage.setItem('theme', 'dark');
      }
    };
  }
})();
