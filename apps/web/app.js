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
  if (tokens) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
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
  if (!res.ok) {
    throw new Error(data.error || `Ошибка (${res.status})`);
  }
  return data;
}

function syncUserUi(user) {
  currentUser = user;
  const guestBox = document.getElementById('auth-guest-box');
  const userBox = document.getElementById('auth-user-box');
  const topBtn = document.getElementById('topbar-auth-btn');
  const mockAvatar = document.getElementById('mock-user-avatar');
  const mockName = document.getElementById('mock-user-name');
  const mockSub = document.getElementById('mock-user-sub');
  const animeTitle = document.getElementById('anime-showcase-title');
  const animeDesc = document.getElementById('anime-showcase-desc');

  if (!user) {
    guestBox?.classList.remove('hidden');
    userBox?.classList.add('hidden');
    if (topBtn) topBtn.textContent = 'Войти / NDZE ID';
    if (mockAvatar) mockAvatar.textContent = 'N';
    if (mockName) mockName.textContent = 'NDZE ID';
    if (mockSub) mockSub.textContent = 'Войдите на сайте';
    return;
  }

  guestBox?.classList.add('hidden');
  userBox?.classList.remove('hidden');
  if (topBtn) topBtn.textContent = `@${user.username}`;

  const initial = (user.displayName || user.username || 'N').slice(0, 1).toUpperCase();
  const avatarHtml = user.avatarUrl
    ? `<img src="${escapeHtml(user.avatarUrl)}" alt="${escapeHtml(user.displayName)}" />`
    : `<span>${escapeHtml(initial)}</span>`;

  const cabAvatar = document.getElementById('cab-avatar');
  if (cabAvatar) cabAvatar.innerHTML = avatarHtml;
  if (mockAvatar) mockAvatar.innerHTML = avatarHtml;
  if (mockName) mockName.textContent = user.displayName;
  if (mockSub) mockSub.textContent = `@${user.username}`;

  const titleEl = document.getElementById('cab-display-title');
  const emailEl = document.getElementById('cab-email-sub');
  if (titleEl) titleEl.textContent = `${user.displayName} (@${user.username})`;
  if (emailEl) emailEl.textContent = user.email;

  document.getElementById('cab-display').value = user.displayName || '';
  document.getElementById('cab-username').value = user.username || '';
  document.getElementById('cab-anime').value = user.favoriteAnime || '';
  document.getElementById('cab-bio').value = user.bio || '';
  document.getElementById('cab-public').checked = Boolean(user.isPublic);

  const pubLink = document.getElementById('cab-public-link');
  if (pubLink) {
    pubLink.href = `/u/${user.username}`;
    pubLink.textContent = `/u/${user.username}`;
  }

  if (user.favoriteAnime && animeTitle && animeDesc) {
    animeTitle.textContent = `Любимое аниме: ${user.favoriteAnime}`;
    animeDesc.textContent = `Сохранено в твоём NDZE ID (@${user.username}). ${
      user.isPublic
        ? `Отображается на публичной странице /u/${user.username}.`
        : 'Включи публичный профиль в кабинете, чтобы показать его на /u/' + user.username + '.'
    }`;
  }
}

async function restoreSession() {
  currentTokens = loadSavedTokens();
  if (!currentTokens?.accessToken) {
    syncUserUi(null);
    return;
  }
  try {
    const me = await apiFetch('/api/v1/me');
    syncUserUi(me);
  } catch {
    saveTokens(null);
    syncUserUi(null);
  }
}

async function hydrateReleaseLinks() {
  const badge = document.getElementById('release-badge');
  const status = document.getElementById('release-status');
  const winBtn = document.getElementById('btn-win-exe');
  const appImgBtn = document.getElementById('btn-linux-appimage');
  const debBtn = document.getElementById('btn-linux-deb');

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
    if (!res.ok) throw new Error('no release yet');
    const rel = await res.json();
    if (rel.tag_name && badge) badge.textContent = `Релиз ${rel.tag_name}`;

    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const exe = assets.find((a) => a.name.endsWith('.exe'));
    const msi = assets.find((a) => a.name.endsWith('.msi'));
    const appImage = assets.find((a) => a.name.endsWith('.AppImage'));
    const deb = assets.find((a) => a.name.endsWith('.deb'));

    if (winBtn && (exe || msi)) {
      winBtn.href = (exe || msi).browser_download_url;
      winBtn.textContent = exe ? 'Скачать для Windows (.exe)' : 'Скачать для Windows (.msi)';
    }
    if (appImgBtn && appImage) appImgBtn.href = appImage.browser_download_url;
    if (debBtn && deb) {
      debBtn.href = deb.browser_download_url;
      debBtn.textContent = 'Linux (.deb)';
    }
    if (status && assets.length > 0) {
      status.textContent = `Готово установщиков в ${rel.tag_name}: ${assets.length}.`;
    }
  } catch {
    if (winBtn) winBtn.href = RELEASES_URL;
    if (appImgBtn) appImgBtn.href = RELEASES_URL;
    if (debBtn) debBtn.href = RELEASES_URL;
  }
}

async function checkApiHealth() {
  const pill = document.getElementById('api-health-pill');
  const urlDisplay = document.getElementById('api-url-display');
  if (urlDisplay) urlDisplay.textContent = window.location.origin;

  try {
    const res = await fetch('/health');
    if (!res.ok) throw new Error('unhealthy');
    const data = await res.json();
    if (pill && data.status === 'ok') {
      pill.textContent = '● NDZE ID онлайн';
    }
  } catch {
    if (pill) pill.textContent = 'NDZE ID офлайн';
  }
}

async function renderPublicProfile(username) {
  const landing = document.getElementById('landing-view');
  const view = document.getElementById('profile-view');
  const card = document.getElementById('profile-card');
  landing.classList.add('hidden');
  view.classList.remove('hidden');
  card.innerHTML = '<div class="muted">Загрузка профиля NDZE ID…</div>';

  try {
    const res = await fetch(`/api/v1/public/u/${encodeURIComponent(username)}`);
    if (!res.ok) {
      card.innerHTML = `
        <h2 style="margin-top:0">Профиль @${escapeHtml(username)} скрыт или не найден</h2>
        <p class="muted">
          В NDZE ID профили закрыты по умолчанию. Владелец может открыть публичную страницу
          в кабинете на сайте или в настройках лаунчера Мох.
        </p>
      `;
      return;
    }
    const p = await res.json();
    const initial = (p.displayName || p.username || 'N').slice(0, 1).toUpperCase();
    const joined = p.createdAt
      ? new Date(p.createdAt).toLocaleDateString('ru-RU', {
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        })
      : '';

    card.innerHTML = `
      <div class="profile-header">
        <div class="profile-avatar">
          ${
            p.avatarUrl
              ? `<img src="${escapeHtml(p.avatarUrl)}" alt="${escapeHtml(p.displayName)}" />`
              : `<span>${escapeHtml(initial)}</span>`
          }
        </div>
        <div>
          <h1 style="margin:0;font-size:26px">${escapeHtml(p.displayName)}</h1>
          <div class="muted">@${escapeHtml(p.username)}</div>
          ${joined ? `<div class="small muted" style="margin-top:4px">В Мох с ${escapeHtml(joined)}</div>` : ''}
        </div>
      </div>
      ${
        p.favoriteAnime
          ? `<div style="margin-bottom:14px"><span class="pill accent">★ Любимое аниме: ${escapeHtml(p.favoriteAnime)}</span></div>`
          : ''
      }
      <p style="margin:0">${p.bio ? escapeHtml(p.bio) : '<span class="muted">Описание пока не добавлено.</span>'}</p>
    `;
  } catch {
    card.innerHTML = '<h2 style="margin-top:0">Не удалось загрузить профиль</h2>';
  }
}

function handleRoute() {
  const match = window.location.pathname.match(/^\/u\/([a-zA-Z0-9_]{3,24})\/?$/);
  if (match) {
    void renderPublicProfile(match[1]);
  } else {
    document.getElementById('profile-view')?.classList.add('hidden');
    document.getElementById('landing-view')?.classList.remove('hidden');
  }
}

// Interactive mockup tabs
document.querySelectorAll('[data-mock-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-mock-tab');
    document.querySelectorAll('[data-mock-tab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    ['home', 'instances', 'downloads'].forEach((id) => {
      document.getElementById(`mock-panel-${id}`)?.classList.toggle('hidden', id !== target);
    });
  });
});

// Cabinet tabs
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

// Scroll to cabinet buttons
const scrollToCabinet = () => {
  if (window.location.pathname.startsWith('/u/')) {
    window.history.pushState({}, '', '/#cabinet');
    handleRoute();
  }
  document.getElementById('cabinet')?.scrollIntoView({ behavior: 'smooth' });
};
document.getElementById('topbar-auth-btn')?.addEventListener('click', scrollToCabinet);
document.getElementById('hero-open-register')?.addEventListener('click', scrollToCabinet);
document.getElementById('anime-edit-btn')?.addEventListener('click', () => {
  scrollToCabinet();
  document.getElementById(currentUser ? 'cab-anime' : 'reg-anime')?.focus();
});

// Register on site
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
        email,
        password,
        username,
        displayName,
        deviceName: 'Веб-кабинет Мох',
        platform: 'web',
      }),
    });

    saveTokens({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      sessionId: res.sessionId,
    });

    if (favoriteAnime) {
      const updated = await apiFetch('/api/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({ favoriteAnime }),
      });
      syncUserUi(updated);
    } else {
      syncUserUi(await apiFetch('/api/v1/me'));
    }
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

// Login on site
logForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');
  try {
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const res = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        deviceName: 'Веб-кабинет Мох',
        platform: 'web',
      }),
    });
    saveTokens({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      sessionId: res.sessionId,
    });
    syncUserUi(await apiFetch('/api/v1/me'));
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

// Save profile in cabinet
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
    statusEl.textContent = 'Профиль NDZE ID сохранён и синхронизирован с лаунчером!';
    statusEl.classList.remove('hidden');
  } catch (err) {
    statusEl.textContent = err.message;
    statusEl.style.color = 'var(--danger)';
    statusEl.classList.remove('hidden');
  }
});

// Logout
document.getElementById('cab-logout-btn')?.addEventListener('click', async () => {
  try {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
  } catch {}
  saveTokens(null);
  syncUserUi(null);
});

// Copy server URL for launcher
document.getElementById('copy-server-btn')?.addEventListener('click', async () => {
  await navigator.clipboard.writeText(window.location.origin);
  const btn = document.getElementById('copy-server-btn');
  if (btn) {
    btn.textContent = 'Скопировано!';
    setTimeout(() => (btn.textContent = 'Скопировать'), 1800);
  }
});

// Public profile search
document.getElementById('profile-search-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = document.getElementById('username-input')?.value.trim();
  if (!val) return;
  window.history.pushState({}, '', `/u/${encodeURIComponent(val)}`);
  handleRoute();
});

window.addEventListener('popstate', handleRoute);

handleRoute();
void restoreSession();
void hydrateReleaseLinks();
void checkApiHealth();
