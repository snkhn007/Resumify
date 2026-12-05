/* =============================================================
   dashboard.js — loads and manages saved resumes
   Navbar/logout is handled by navbar.js — do NOT duplicate here.
   ============================================================= */

'use strict';

const resumeGrid     = document.getElementById('resumeGrid');
const resumesLoading = document.getElementById('resumesLoading');
const resumesEmpty   = document.getElementById('resumesEmpty');
const resumesError   = document.getElementById('resumesError');
const resumesErrorMsg= document.getElementById('resumesErrorMsg');
const resumeCount    = document.getElementById('resumeCount');

// Delete modal elements
const deleteOverlay    = document.getElementById('deleteOverlay');
const deleteResumeName = document.getElementById('deleteResumeName');
const cancelDeleteBtn  = document.getElementById('cancelDeleteBtn');
const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

let pendingDeleteId   = null;
let pendingDeleteCard = null;

/* ----- Helpers ----- */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric'
  });
}

function getInitials(name) {
  if (!name) return 'R';
  const parts = name.trim().split(' ').filter(Boolean);
  if (!parts.length) return 'R';
  return parts.length > 1
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : parts[0][0].toUpperCase();
}

function renderVisibilityButton(btn, visibility) {
  const isShared = visibility === 'recruiters';
  btn.dataset.visibility = isShared ? 'recruiters' : 'private';
  btn.title = isShared
    ? 'Visible to recruiters — click to make private'
    : 'Private — click to share with recruiters';
  btn.innerHTML = isShared
    ? '<i class="bi bi-eye"></i> Shared'
    : '<i class="bi bi-lock"></i> Private';
}

/* ----- Build a resume card DOM node ----- */

function createResumeCard(resume) {
  const card = document.createElement('div');
  card.className  = 'resume-card';
  card.dataset.id = resume._id;

  const getTemplateRoute = (templateName) => {
    switch (templateName) {
      case 'Google SWE':
        return '/user/template02';
      case 'Amazon SWE':
        return '/user/template03';
      default:
        return '/user/templates';
    }
  };

  const templateRoute = getTemplateRoute(resume.templateName);
  const visibility = resume.visibility === 'recruiters' ? 'recruiters' : 'private';

  card.innerHTML = `
    <div class="resume-card-preview">
      <div class="resume-card-initials">${escapeHtml(getInitials(resume.fullName))}</div>
      <span class="resume-card-template">${escapeHtml(resume.templateName || 'Classic')}</span>
    </div>
    <div class="resume-card-body">
      <h3 class="resume-card-title">${escapeHtml(resume.title || 'Untitled Resume')}</h3>
      <p class="resume-card-name">${escapeHtml(resume.fullName || '—')}</p>
      <p class="resume-card-date">Updated ${escapeHtml(formatDate(resume.updatedAt))}</p>
    </div>
    <div class="resume-card-actions">
      <a
        href="${templateRoute}?resumeId=${encodeURIComponent(resume._id)}"
        class="btn btn-light resume-card-btn"
        title="Edit this resume"
      >
        <i class="bi bi-pencil"></i> Edit
      </a>
      <button
        type="button"
        class="btn btn-light resume-card-btn visibility-btn"
        data-id="${escapeHtml(resume._id)}"
        data-visibility="${visibility}"
      ></button>
      <button
        type="button"
        class="btn btn-danger resume-card-btn delete-btn"
        data-id="${escapeHtml(resume._id)}"
        data-title="${escapeHtml(resume.title || 'Untitled Resume')}"
        title="Delete this resume"
      >
        <i class="bi bi-trash"></i>
      </button>
    </div>
  `;

  const visBtn = card.querySelector('.visibility-btn');
  renderVisibilityButton(visBtn, visibility);

  return card;
}

/* ----- Load all resumes ----- */

async function loadResumes() {
  resumesLoading.style.display = 'flex';
  resumeGrid.style.display     = 'none';
  resumesEmpty.style.display   = 'none';
  resumesError.style.display   = 'none';

  try {
    const res  = await fetch('/api/resumes');
    const data = await res.json();

    if (!res.ok) {
      if (res.status === 401) {
        window.location.href = '/user/login';
        return;
      }
      throw new Error(data.message || 'Failed to load resumes');
    }

    resumesLoading.style.display = 'none';
    const { resumes } = data;

    resumeCount.textContent =
      `${resumes.length} resume${resumes.length !== 1 ? 's' : ''}`;

    if (resumes.length === 0) {
      resumesEmpty.style.display = 'flex';
      return;
    }

    resumeGrid.innerHTML = '';
    resumes.forEach(r => resumeGrid.appendChild(createResumeCard(r)));
    resumeGrid.style.display = 'grid';

    // Wire visibility toggle buttons
    resumeGrid.querySelectorAll('.visibility-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const current = btn.dataset.visibility;
        const next = current === 'recruiters' ? 'private' : 'recruiters';
        btn.disabled = true;
        try {
          const resp = await fetch(`/api/resumes/${encodeURIComponent(id)}/visibility`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ visibility: next }),
          });
          if (resp.ok) {
            renderVisibilityButton(btn, next);
          }
        } catch (_) {
          // Keep previous state on network error
        } finally {
          btn.disabled = false;
        }
      });
    });

    // Wire delete buttons
    resumeGrid.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pendingDeleteId   = btn.dataset.id;
        pendingDeleteCard = btn.closest('.resume-card');
        deleteResumeName.textContent = btn.dataset.title;
        deleteOverlay.style.display  = 'flex';
      });
    });
  } catch (err) {
    resumesLoading.style.display  = 'none';
    resumesErrorMsg.textContent   = err.message;
    resumesError.style.display    = 'flex';
  }
}

/* ----- Delete: confirm ----- */

confirmDeleteBtn.addEventListener('click', async () => {
  if (!pendingDeleteId) return;

  confirmDeleteBtn.disabled  = true;
  confirmDeleteBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Deleting...';

  try {
    const res = await fetch(`/api/resumes/${encodeURIComponent(pendingDeleteId)}`, {
      method: 'DELETE'
    });

    if (res.ok) {
      pendingDeleteCard?.remove();

      const remaining = resumeGrid.querySelectorAll('.resume-card').length;
      resumeCount.textContent =
        `${remaining} resume${remaining !== 1 ? 's' : ''}`;

      if (remaining === 0) {
        resumeGrid.style.display   = 'none';
        resumesEmpty.style.display = 'flex';
      }
    }
  } catch (_) {}

  closeDeleteModal();
  confirmDeleteBtn.disabled  = false;
  confirmDeleteBtn.innerHTML = 'Delete';
});

/* ----- Delete: cancel / close ----- */

function closeDeleteModal() {
  deleteOverlay.style.display = 'none';
  pendingDeleteId   = null;
  pendingDeleteCard = null;
}

cancelDeleteBtn.addEventListener('click', closeDeleteModal);

deleteOverlay.addEventListener('click', (e) => {
  if (e.target === deleteOverlay) closeDeleteModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && deleteOverlay.style.display === 'flex') {
    closeDeleteModal();
  }
});

/* ----- Init ----- */
loadResumes();
