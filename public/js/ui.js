'use strict';

(function () {
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const lowered = trimmed.replace(/[\s\u0000-\u001F]+/g, '').toLowerCase();
    if (
      lowered.startsWith('javascript:') ||
      lowered.startsWith('data:') ||
      lowered.startsWith('vbscript:')
    ) {
      return '';
    }
    return /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
  }

  function toast(message, type = 'info', duration = 3200) {
    let wrap = document.getElementById('uiToastWrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'uiToastWrap';
      wrap.className = 'ui-toast-wrap';
      document.body.appendChild(wrap);
    }

    const iconClass =
      type === 'success' ? 'bi-check-circle-fill'
        : type === 'error' ? 'bi-x-circle-fill'
        : 'bi-info-circle-fill';

    const el = document.createElement('div');
    el.className = `ui-toast ui-toast--${type}`;
    el.innerHTML = `<i class="bi ${iconClass}"></i><span>${escapeHtml(message)}</span>`;
    wrap.appendChild(el);

    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity 150ms ease, transform 150ms ease';
      setTimeout(() => el.remove(), 160);
    }, duration);
  }

  // Mobile sidebar drawer handling
  document.addEventListener('DOMContentLoaded', () => {
    const sidebar = document.getElementById('appSidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const openBtn = document.getElementById('sidebarToggleBtn');
    const closeBtn = document.getElementById('sidebarCloseBtn');

    function closeSidebar() {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('open');
      openBtn?.setAttribute('aria-expanded', 'false');
    }

    function openSidebar() {
      sidebar?.classList.add('open');
      backdrop?.classList.add('open');
      openBtn?.setAttribute('aria-expanded', 'true');
    }

    openBtn?.addEventListener('click', openSidebar);
    closeBtn?.addEventListener('click', closeSidebar);
    backdrop?.addEventListener('click', closeSidebar);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar?.classList.contains('open')) {
        closeSidebar();
      }
    });

    // Wire sidebar logout button if present
    const sidebarLogoutBtn = document.getElementById('sidebarLogoutBtn');
    if (sidebarLogoutBtn) {
      sidebarLogoutBtn.addEventListener('click', async () => {
        sidebarLogoutBtn.disabled = true;
        try {
          await fetch('/api/auth/logout', { method: 'POST' });
        } catch (_) {}
        window.location.href = '/user/login';
      });
    }
  });

  window.ResumifyUI = {
    escapeHtml,
    safeUrl,
    toast,
  };
})();
