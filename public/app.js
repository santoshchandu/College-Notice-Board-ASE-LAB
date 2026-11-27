const API = '/api';
const ADMIN_KEY = 'cnb-admin-password';

const state = {
  notices: [],
  categories: [],
  category: 'All',
  query: '',
  editingId: null,
};

const els = {
  grid: document.getElementById('noticeGrid'),
  empty: document.getElementById('emptyState'),
  stats: document.getElementById('stats'),
  chips: document.getElementById('categoryChips'),
  search: document.getElementById('searchInput'),
  newBtn: document.getElementById('newNoticeBtn'),
  dialog: document.getElementById('noticeDialog'),
  dialogTitle: document.getElementById('dialogTitle'),
  form: document.getElementById('noticeForm'),
  formError: document.getElementById('formError'),
  title: document.getElementById('titleInput'),
  category: document.getElementById('categoryInput'),
  priority: document.getElementById('priorityInput'),
  author: document.getElementById('authorInput'),
  expiry: document.getElementById('expiryInput'),
  body: document.getElementById('bodyInput'),
  pinned: document.getElementById('pinnedInput'),
  counter: document.getElementById('bodyCounter'),
  save: document.getElementById('saveBtn'),
  cancel: document.getElementById('cancelBtn'),
  close: document.getElementById('closeDialogBtn'),
  toast: document.getElementById('toast'),
};

/* -------------------------------- helpers -------------------------------- */

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

function formatDate(iso) {
  if (!iso) return '';
  return dateFmt.format(new Date(`${iso}T00:00:00`));
}

function relativeTime(isoTimestamp) {
  const then = new Date(isoTimestamp).getTime();
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return dateFmt.format(new Date(isoTimestamp));
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

let toastTimer;
function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle('is-error', isError);
  els.toast.hidden = false;
  requestAnimationFrame(() => els.toast.classList.add('is-visible'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
    setTimeout(() => (els.toast.hidden = true), 200);
  }, 3200);
}

/* --------------------------------- API ----------------------------------- */

async function api(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers };
  const password = sessionStorage.getItem(ADMIN_KEY);
  if (password) headers['x-admin-password'] = password;

  let res = await fetch(`${API}${path}`, { ...options, headers });

  if (res.status === 401) {
    const entered = window.prompt('This board requires an admin password to make changes:');
    if (entered) {
      sessionStorage.setItem(ADMIN_KEY, entered);
      headers['x-admin-password'] = entered;
      res = await fetch(`${API}${path}`, { ...options, headers });
      if (res.status === 401) {
        sessionStorage.removeItem(ADMIN_KEY);
        throw new Error('Incorrect admin password.');
      }
    } else {
      throw new Error('Admin password is required.');
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
  return data;
}

/* ------------------------------- rendering ------------------------------- */

function renderChips() {
  const counts = new Map();
  for (const n of state.notices) counts.set(n.category, (counts.get(n.category) ?? 0) + 1);

  const categories = ['All', ...state.categories];
  els.chips.replaceChildren(
    ...categories.map((category) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.dataset.category = category;
      btn.setAttribute('aria-pressed', String(state.category === category));
      const count = category === 'All' ? state.notices.length : (counts.get(category) ?? 0);
      btn.innerHTML = `${escapeHtml(category)}<span class="chip-count">${count}</span>`;
      btn.addEventListener('click', () => {
        state.category = category;
        renderChips();
        loadNotices();
      });
      return btn;
    }),
  );
}

function renderStats(stats) {
  const cards = [
    { label: 'Total notices', value: stats.total },
    { label: 'Pinned', value: stats.pinned },
    { label: 'Expiring in 7 days', value: stats.expiringSoon, alert: stats.expiringSoon > 0 },
    { label: 'Expired', value: stats.expired },
  ];
  els.stats.replaceChildren(
    ...cards.map(({ label, value, alert }) => {
      const el = document.createElement('div');
      el.className = `stat${alert ? ' is-alert' : ''}`;
      el.innerHTML = `<div class="stat-value">${value}</div><div class="stat-label">${label}</div>`;
      return el;
    }),
  );
}

function cardTemplate(n) {
  const badges = [
    n.pinned ? '<span class="tag pinned">Pinned</span>' : '',
    `<span class="tag">${escapeHtml(n.category)}</span>`,
    n.priority === 'urgent' ? '<span class="tag urgent">Urgent</span>' : '',
    n.expired ? '<span class="tag expired">Expired</span>' : '',
  ]
    .filter(Boolean)
    .join('');

  const expiry = n.expires_on
    ? `<span>${n.expired ? 'Expired' : 'Expires'} ${formatDate(n.expires_on)}</span>`
    : '<span>No expiry</span>';

  return `
    <article class="card${n.pinned ? ' is-pinned' : ''}${n.expired ? ' is-expired' : ''}" data-priority="${n.priority}" data-id="${n.id}">
      <div class="card-head">
        <div class="tag-row">${badges}</div>
      </div>
      <h3>${escapeHtml(n.title)}</h3>
      <p class="body" data-body>${escapeHtml(n.body)}</p>
      <button type="button" class="read-more" data-action="expand" hidden>Read more</button>
      <div class="card-foot">
        <div class="meta">
          <span><strong>${escapeHtml(n.author)}</strong></span>
          <span title="${timeFmt.format(new Date(n.created_at))}">${relativeTime(n.created_at)} · ${expiry}</span>
        </div>
        <div class="actions">
          <button type="button" data-action="pin">${n.pinned ? 'Unpin' : 'Pin'}</button>
          <button type="button" data-action="edit">Edit</button>
          <button type="button" class="danger" data-action="delete">Delete</button>
        </div>
      </div>
    </article>`;
}

function renderNotices() {
  els.grid.setAttribute('aria-busy', 'false');
  if (state.notices.length === 0) {
    els.grid.replaceChildren();
    els.empty.hidden = false;
    return;
  }
  els.empty.hidden = true;
  els.grid.innerHTML = state.notices.map(cardTemplate).join('');

  for (const card of els.grid.querySelectorAll('.card')) {
    const body = card.querySelector('[data-body]');
    const more = card.querySelector('[data-action="expand"]');
    if (body && more && body.scrollHeight > body.clientHeight + 4) {
      more.hidden = false;
      more.addEventListener('click', () => {
        const open = body.classList.toggle('is-open');
        more.textContent = open ? 'Show less' : 'Read more';
      });
    }
  }
}

function renderSkeletons() {
  els.empty.hidden = true;
  els.grid.setAttribute('aria-busy', 'true');
  els.grid.innerHTML = Array.from({ length: 6 }, () => '<div class="skeleton"></div>').join('');
}

/* -------------------------------- loading -------------------------------- */

async function loadMeta() {
  const meta = await api('/meta');
  state.categories = meta.categories;
  els.category.replaceChildren(
    ...meta.categories.map((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      return opt;
    }),
  );
}

async function loadNotices() {
  const params = new URLSearchParams();
  if (state.query) params.set('q', state.query);
  if (state.category !== 'All') params.set('category', state.category);

  const [{ notices }, stats] = await Promise.all([
    api(`/notices?${params.toString()}`),
    api('/stats'),
  ]);

  state.notices = notices;
  renderStats(stats);
  renderChips();
  renderNotices();
}

async function refresh() {
  try {
    await loadNotices();
  } catch (err) {
    toast(err.message, true);
  }
}

/* --------------------------------- form ---------------------------------- */

function openDialog(notice = null) {
  state.editingId = notice?.id ?? null;
  els.dialogTitle.textContent = notice ? 'Edit notice' : 'Post a notice';
  els.save.textContent = notice ? 'Save changes' : 'Publish notice';
  els.formError.hidden = true;
  els.form.reset();

  els.title.value = notice?.title ?? '';
  els.category.value = notice?.category ?? 'General';
  els.priority.value = notice?.priority ?? 'normal';
  els.author.value = notice?.author ?? '';
  els.expiry.value = notice?.expires_on ?? '';
  els.body.value = notice?.body ?? '';
  els.pinned.checked = Boolean(notice?.pinned);
  updateCounter();

  els.dialog.showModal();
  els.title.focus();
}

function closeDialog() {
  els.dialog.close();
  state.editingId = null;
}

function updateCounter() {
  els.counter.textContent = `${els.body.value.length} / 5000`;
}

async function submitForm(event) {
  event.preventDefault();
  const payload = {
    title: els.title.value.trim(),
    body: els.body.value.trim(),
    category: els.category.value,
    priority: els.priority.value,
    author: els.author.value.trim(),
    expires_on: els.expiry.value || null,
    pinned: els.pinned.checked,
  };

  const localErrors = [];
  if (payload.title.length < 5) localErrors.push('Title must be at least 5 characters.');
  if (payload.body.length < 10) localErrors.push('Notice text must be at least 10 characters.');
  if (payload.expires_on && payload.expires_on < todayIso())
    localErrors.push('Expiry date is in the past. Pick a future date or leave it empty.');

  if (localErrors.length) {
    els.formError.textContent = localErrors.join(' ');
    els.formError.hidden = false;
    return;
  }

  els.save.disabled = true;
  els.save.textContent = 'Saving…';
  try {
    if (state.editingId) {
      await api(`/notices/${state.editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Notice updated.');
    } else {
      await api('/notices', { method: 'POST', body: JSON.stringify(payload) });
      toast('Notice published.');
    }
    closeDialog();
    await refresh();
  } catch (err) {
    els.formError.textContent = err.message;
    els.formError.hidden = false;
  } finally {
    els.save.disabled = false;
    els.save.textContent = state.editingId ? 'Save changes' : 'Publish notice';
  }
}

/* -------------------------------- actions -------------------------------- */

async function handleCardAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const card = button.closest('.card');
  const id = Number(card.dataset.id);
  const notice = state.notices.find((n) => n.id === id);
  if (!notice) return;

  const action = button.dataset.action;

  if (action === 'edit') {
    openDialog(notice);
    return;
  }

  if (action === 'delete') {
    if (!window.confirm(`Delete “${notice.title}”? This cannot be undone.`)) return;
    try {
      await api(`/notices/${id}`, { method: 'DELETE' });
      toast('Notice deleted.');
      await refresh();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  if (action === 'pin') {
    const pinned = !notice.pinned;
    try {
      await api(`/notices/${id}/pin`, { method: 'PATCH', body: JSON.stringify({ pinned }) });
      toast(pinned ? 'Notice pinned to the top.' : 'Notice unpinned.');
      await refresh();
    } catch (err) {
      toast(err.message, true);
    }
  }
}

/* --------------------------------- wiring -------------------------------- */

let searchTimer;
els.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = els.search.value.trim();
    loadNotices().catch((err) => toast(err.message, true));
  }, 220);
});

els.newBtn.addEventListener('click', () => openDialog());
els.cancel.addEventListener('click', closeDialog);
els.close.addEventListener('click', closeDialog);
els.form.addEventListener('submit', submitForm);
els.body.addEventListener('input', updateCounter);
els.grid.addEventListener('click', handleCardAction);

els.dialog.addEventListener('click', (event) => {
  const rect = els.dialog.getBoundingClientRect();
  const outside =
    event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  if (outside) closeDialog();
});

async function init() {
  renderSkeletons();
  try {
    await loadMeta();
    await loadNotices();
  } catch (err) {
    els.grid.replaceChildren();
    els.grid.setAttribute('aria-busy', 'false');
    els.empty.hidden = false;
    els.empty.textContent = `Could not load notices: ${err.message}`;
    toast(err.message, true);
  }
}

init();
