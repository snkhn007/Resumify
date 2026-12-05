'use strict';

(function () {
  const profileForm = document.getElementById('profileForm');
  const profileMsg = document.getElementById('profileMsg');
  const passwordForm = document.getElementById('passwordForm');
  const passwordMsg = document.getElementById('passwordMsg');

  function showBanner(el, text, isError) {
    if (!el) return;
    el.textContent = text;
    el.style.display = 'flex';
    if (isError) {
      el.style.background = 'var(--error-soft)';
      el.style.color = 'var(--error)';
      el.style.borderColor = '#fca5a5';
    } else {
      el.style.background = 'var(--success-soft)';
      el.style.color = 'var(--success)';
      el.style.borderColor = 'rgba(22, 163, 74, 0.3)';
    }
  }

  if (profileForm) {
    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const firstName = document.getElementById('firstName').value.trim();
      const lastName = document.getElementById('lastName').value.trim();

      if (firstName.length < 3 || lastName.length < 3) {
        showBanner(profileMsg, 'First and last name must be at least 3 characters.', true);
        return;
      }

      try {
        const res = await fetch('/api/auth/profile', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firstName, lastName }),
        });
        const data = await res.json();
        if (!res.ok) {
          showBanner(profileMsg, data.message || 'Could not update profile.', true);
          return;
        }
        showBanner(profileMsg, 'Profile updated successfully.', false);
      } catch (_) {
        showBanner(profileMsg, 'Network error. Please try again.', true);
      }
    });
  }

  if (passwordForm) {
    passwordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('currentPassword').value;
      const newPassword = document.getElementById('newPassword').value;

      if (!currentPassword || newPassword.length < 8) {
        showBanner(passwordMsg, 'Enter your current password and a new password of at least 8 characters.', true);
        return;
      }

      try {
        const res = await fetch('/api/auth/password', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          showBanner(passwordMsg, data.message || 'Could not update password.', true);
          return;
        }
        passwordForm.reset();
        showBanner(passwordMsg, 'Password updated successfully.', false);
      } catch (_) {
        showBanner(passwordMsg, 'Network error. Please try again.', true);
      }
    });
  }
})();
