'use strict';

(function () {
  const root = document.documentElement;
  const THEME_KEY = 'resumify-theme';

  function syncThemeIcons() {
    const isDark = root.getAttribute('data-theme') === 'dark';
    document.querySelectorAll('[data-theme-toggle] i, #theme-toggle i').forEach((icon) => {
      icon.className = isDark ? 'bi bi-moon-stars-fill' : 'bi bi-sun-fill';
    });
  }

  function applyTheme(theme) {
    if (theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
    localStorage.setItem(THEME_KEY, theme);
    localStorage.setItem('theme', theme);
    syncThemeIcons();
  }

  // Initial sync (FOUC script in <head> sets attribute; this syncs icons)
  const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem('theme') || 'light';
  applyTheme(saved === 'dark' ? 'dark' : 'light');

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('#theme-toggle, [data-theme-toggle]');
    if (!trigger) return;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });
})();
