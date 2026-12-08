const REPO = 'ndzeone/mox-launcher';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const STORAGE_KEY = 'mokh_web_ndze_tokens';

let currentTokens = null;
let currentUser = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function loadSavedTokens() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveTokens(tokens) {
  currentTokens = tokens;
  if (tokens) localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  else localStorage.removeItem(STORAGE_KEY);
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (currentTokens?.accessToken) {
    headers.set('Authorization', `Bearer ${currentTokens.accessToken}`);
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка (${res.status})`);
  return data;
}

// === Multi-page SPA Router ===
const STATIC_PAGES = {
  '/': 'page-home',
  '/launcher': 'page-launcher',
  '/server': 'page-server',
  '/media': 'page-media',
  '/privacy': 'page-privacy',
  '/terms': 'page-terms',
  '/sales': 'page-sales',
};

function navigate(path) {
  if (window.location.pathname !== path) {
    window.history.pushState({}, '', path);
  }
  renderRoute();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderRoute() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  document.querySelectorAll('.page-view').forEach((el) => el.classList.add('hidden'));
  document.querySelectorAll('.nav-link').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('data-route') === path);
  });

  const profileMatch = path.match(/^\/u\/([a-zA-Z0-9_]{3,24})$/);
  if (profileMatch) {
    document.getElementById('page-profile')?.classList.remove('hidden');
    void renderPublicProfile(profileMatch[1]);
    return;
  }

  const targetId = STATIC_PAGES[path] || 'page-home';
  document.getElementById(targetId)?.classList.remove('hidden');
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-route]');
  if (!link) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  navigate(link.getAttribute('data-route'));
});

window.addEventListener('popstate', renderRoute);

// === Modal ===
const modal = document.getElementById('auth-modal');
function openAuthModal() { modal?.classList.remove('hidden'); }
function closeAuthModal() { modal?.classList.add('hidden'); }

document.getElementById('topbar-auth-btn')?.addEventListener('click', openAuthModal);
document.getElementById('home-open-auth')?.addEventListener('click', openAuthModal);
document.getElementById('close-auth-modal')?.addEventListener('click', closeAuthModal);
modal?.addEventListener('click', (e) => { if (e.target === modal) closeAuthModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAuthModal(); });

function syncUserUi(user) {
  currentUser = user;
  const guestBox = document.getElementById('auth-guest-box');
  const userBox = document.getElementById('auth-user-box');
  const topBtn = document.getElementById('topbar-auth-btn');

  if (!user) {
    guestBox?.classList.remove('hidden');
    userBox?.classList.add('hidden');
    if (topBtn) topBtn.textContent = 'NDZE ID';
    return;
  }

  guestBox?.classList.add('hidden');
  userBox?.classList.remove('hidden');
  if (topBtn) topBtn.textContent = `@${user.username}`;

  const initial = (user.displayName || user.username || 'N').slice(0, 1).toUpperCase();
  const cabAvatar = document.getElementById('cab-avatar');
  if (cabAvatar) {
    cabAvatar.innerHTML = user.avatarUrl
      ? `<img src="${escapeHtml(user.avatarUrl)}" alt="${escapeHtml(user.displayName)}" />`
      : `<span>${escapeHtml(initial)}</span>`;
  }

  document.getElementById('cab-display-title').textContent = `${user.displayName} (@${user.username})`;
  document.getElementById('cab-email-sub').textContent = user.email;
  document.getElementById('cab-display').value = user.displayName || '';
  document.getElementById('cab-username').value = user.username || '';
  document.getElementById('cab-anime').value = user.favoriteAnime || '';
  document.getElementById('cab-bio').value = user.bio || '';
  document.getElementById('cab-public').checked = Boolean(user.isPublic);

  const pubLink = document.getElementById('cab-public-link');
  if (pubLink) {
    pubLink.href = `/u/${user.username}`;
    pubLink.setAttribute('data-route', `/u/${user.username}`);
    pubLink.textContent = `/u/${user.username}`;
  }
}

async function restoreSession() {
  currentTokens = loadSavedTokens();
  if (!currentTokens?.accessToken) {
    syncUserUi(null);
    return;
  }
  try {
    syncUserUi(await apiFetch('/api/v1/me'));
  } catch {
    saveTokens(null);
    syncUserUi(null);
  }
}

// Auth tabs & forms
const tabReg = document.getElementById('tab-register');
const tabLog = document.getElementById('tab-login');
const regForm = document.getElementById('register-form');
const logForm = document.getElementById('login-form');

tabReg?.addEventListener('click', () => {
  tabReg.classList.add('active');
  tabLog?.classList.remove('active');
  regForm?.classList.remove('hidden');
  logForm?.classList.add('hidden');
});

tabLog?.addEventListener('click', () => {
  tabLog.classList.add('active');
  tabReg?.classList.remove('active');
  logForm?.classList.remove('hidden');
  regForm?.classList.add('hidden');
});

regForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('reg-error');
  errEl.classList.add('hidden');
  try {
    const email = document.getElementById('reg-email').value.trim();
    const username = document.getElementById('reg-username').value.trim();
    const displayName = document.getElementById('reg-display').value.trim() || username;
    const favoriteAnime = document.getElementById('reg-anime').value.trim();
    const password = document.getElementById('reg-password').value;

    const res = await apiFetch('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email, password, username, displayName,
        deviceName: 'Веб-кабинет Мох', platform: 'web',
      }),
    });
    saveTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken, sessionId: res.sessionId });
    if (favoriteAnime) {
      syncUserUi(await apiFetch('/api/v1/me', { method: 'PATCH', body: JSON.stringify({ favoriteAnime }) }));
    } else {
      syncUserUi(await apiFetch('/api/v1/me'));
    }
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

logForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');
  try {
    const res = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('login-email').value.trim(),
        password: document.getElementById('login-password').value,
        deviceName: 'Веб-кабинет Мох', platform: 'web',
      }),
    });
    saveTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken, sessionId: res.sessionId });
    syncUserUi(await apiFetch('/api/v1/me'));
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('cab-profile-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('cab-status');
  statusEl.classList.add('hidden');
  try {
    const fileInput = document.getElementById('cab-avatar-file');
    if (fileInput?.files?.[0]) {
      const fd = new FormData();
      fd.append('file', fileInput.files[0]);
      await apiFetch('/api/v1/me/avatar', { method: 'POST', body: fd });
      fileInput.value = '';
    }
    const updated = await apiFetch('/api/v1/me', {
      method: 'PATCH',
      body: JSON.stringify({
        displayName: document.getElementById('cab-display').value.trim(),
        username: document.getElementById('cab-username').value.trim(),
        favoriteAnime: document.getElementById('cab-anime').value.trim(),
        bio: document.getElementById('cab-bio').value.trim(),
        isPublic: document.getElementById('cab-public').checked,
      }),
    });
    syncUserUi(updated);
    statusEl.style.color = 'var(--accent)';
    statusEl.textContent = 'Профиль сохранён и синхронизирован с лаунчером!';
    statusEl.classList.remove('hidden');
  } catch (err) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = err.message;
    statusEl.classList.remove('hidden');
  }
});

document.getElementById('cab-logout-btn')?.addEventListener('click', async () => {
  try { await apiFetch('/api/v1/auth/logout', { method: 'POST' }); } catch {}
  saveTokens(null);
  syncUserUi(null);
});

// === Server Pass Selection & Application Form ===
document.querySelectorAll('[data-select-pass]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const passVal = btn.getAttribute('data-select-pass');
    const sel = document.getElementById('app-pass');
    if (sel && passVal) sel.value = passVal;
    document.getElementById('apply-form-block')?.scrollIntoView({ behavior: 'smooth' });
    document.getElementById('app-nick')?.focus();
  });
});

document.getElementById('server-apply-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('app-status');
  statusEl.classList.add('hidden');
  try {
    const ageRaw = document.getElementById('app-age').value;
    const res = await apiFetch('/api/v1/applications', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUsername: document.getElementById('app-nick').value.trim(),
        discordTag: document.getElementById('app-discord').value.trim(),
        age: ageRaw ? Number(ageRaw) : undefined,
        passType: document.getElementById('app-pass').value,
        aboutText: document.getElementById('app-about').value.trim(),
        plansText: document.getElementById('app-plans').value.trim(),
      }),
    });
    statusEl.style.color = 'var(--accent)';
    statusEl.textContent = `${res.message} (номер заявки: ${res.id.slice(0, 8)})`;
    statusEl.classList.remove('hidden');
    e.target.reset();
  } catch (err) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = err.message;
    statusEl.classList.remove('hidden');
  }
});

// === Public Profile ===
async function renderPublicProfile(username) {
  const card = document.getElementById('profile-card');
  card.innerHTML = '<div class="muted">Загрузка профиля NDZE ID…</div>';
  try {
    const res = await fetch(`/api/v1/public/u/${encodeURIComponent(username)}`);
    if (!res.ok) {
      card.innerHTML = `
        <h2 style="margin-top:0">Профиль @${escapeHtml(username)} скрыт или не найден</h2>
        <p class="muted">По умолчанию профили NDZE ID закрыты. Владелец может открыть страницу в настройках.</p>
      `;
      return;
    }
    const p = await res.json();
    const initial = (p.displayName || p.username || 'N').slice(0, 1).toUpperCase();
    const joined = p.createdAt
      ? new Date(p.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' })
      : '';

    card.innerHTML = `
      <div class="profile-header">
        <div class="profile-avatar">
          ${p.avatarUrl ? `<img src="${escapeHtml(p.avatarUrl)}" alt="${escapeHtml(p.displayName)}" />` : `<span>${escapeHtml(initial)}</span>`}
        </div>
        <div>
          <h1 style="margin:0;font-size:26px">${escapeHtml(p.displayName)}</h1>
          <div class="muted">@${escapeHtml(p.username)}</div>
          ${joined ? `<div class="small muted" style="margin-top:4px">В Мох с ${escapeHtml(joined)}</div>` : ''}
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <span class="px-mini px-player">● PLAYER</span>
        ${p.favoriteAnime ? `<span class="px-mini px-patron">★ ${escapeHtml(p.favoriteAnime)}</span>` : ''}
      </div>
      <p style="margin:0">${p.bio ? escapeHtml(p.bio) : '<span class="muted">Описание пока не добавлено.</span>'}</p>
    `;
  } catch {
    card.innerHTML = '<h2 style="margin-top:0">Не удалось загрузить профиль</h2>';
  }
}

document.getElementById('profile-search-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = document.getElementById('username-input')?.value.trim();
  if (val) navigate(`/u/${encodeURIComponent(val)}`);
});

// === Releases & Health ===
async function hydrateReleaseLinks() {
  const badge = document.getElementById('release-badge');
  const status = document.getElementById('release-status');
  const winBtn = document.getElementById('btn-win-exe');
  const appImgBtn = document.getElementById('btn-linux-appimage');
  const debBtn = document.getElementById('btn-linux-deb');

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
    if (!res.ok) throw new Error();
    const rel = await res.json();
    if (rel.tag_name && badge) badge.textContent = `Релиз ${rel.tag_name}`;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const exe = assets.find((a) => a.name.endsWith('.exe'));
    const msi = assets.find((a) => a.name.endsWith('.msi'));
    const appImage = assets.find((a) => a.name.endsWith('.AppImage'));
    const deb = assets.find((a) => a.name.endsWith('.deb'));
    if (winBtn && (exe || msi)) winBtn.href = (exe || msi).browser_download_url;
    if (appImgBtn && appImage) appImgBtn.href = appImage.browser_download_url;
    if (debBtn && deb) {
      debBtn.href = deb.browser_download_url;
      debBtn.textContent = 'Linux (.deb)';
    }
    if (status && assets.length) status.textContent = `${rel.tag_name} · файлов в релизе: ${assets.length}`;
  } catch {
    if (winBtn) winBtn.href = RELEASES_URL;
    if (appImgBtn) appImgBtn.href = RELEASES_URL;
    if (debBtn) debBtn.href = RELEASES_URL;
  }
}

async function checkApiHealth() {
  const pill = document.getElementById('api-health-pill');
  try {
    const res = await fetch('/health');
    const data = await res.json();
    if (pill && data.status === 'ok') pill.textContent = 'mox.ndze.fun онлайн';
  } catch {
    if (pill) pill.textContent = 'NDZE ID офлайн';
  }
}

renderRoute();
void restoreSession();
void hydrateReleaseLinks();
void checkApiHealth();
