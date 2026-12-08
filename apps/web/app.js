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
  '/passes': 'page-passes',
  '/server': 'page-passes',
  '/media': 'page-media',
  '/launcher': 'page-launcher',
  '/account': 'page-account',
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
    const r = a.getAttribute('data-route');
    a.classList.toggle('active', r === path || (path === '/server' && r === '/passes'));
  });

  const profileMatch = path.match(/^\/u\/([a-zA-Z0-9_]{3,24})$/);
  if (profileMatch) {
    document.getElementById('page-profile')?.classList.remove('hidden');
    void renderPublicProfile(profileMatch[1]);
    return;
  }

  const targetId = STATIC_PAGES[path] || 'page-home';
  document.getElementById(targetId)?.classList.remove('hidden');

  if (targetId === 'page-account' && currentUser) {
    void loadMyPasses();
  }
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-route]');
  if (!link) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  navigate(link.getAttribute('data-route'));
});

window.addEventListener('popstate', renderRoute);

document.getElementById('topbar-auth-btn')?.addEventListener('click', () => navigate('/account'));
document.getElementById('home-open-account')?.addEventListener('click', () => navigate('/account'));

function passTypeLabel(pt) {
  switch (pt) {
    case 'tier1': return 'Проходка Tier 1';
    case 'tier2': return 'Резидент Tier 2';
    case 'tier3': return 'Патрон Tier 3';
    default: return 'Бесплатная заявка';
  }
}

function statusLabel(st) {
  if (st === 'approved') return 'Активна (в вайтлисте)';
  if (st === 'rejected') return 'Отклонена';
  return 'На рассмотрении';
}

async function loadMyPasses() {
  const box = document.getElementById('my-passes-box');
  if (!box || !currentTokens?.accessToken) return;
  try {
    const data = await apiFetch('/api/v1/applications/mine');
    const list = data.applications || [];
    if (list.length === 0) {
      box.innerHTML =
        '<p class="muted" style="margin:0">У тебя пока нет оформленной проходки или заявки на этот сезон.</p>';
      return;
    }
    box.innerHTML = list
      .map(
        (a) => `
      <div style="padding:12px 14px;border-radius:12px;background:#0C0E0D;border:1px solid var(--border-strong);margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong>${escapeHtml(passTypeLabel(a.passType))}</strong>
          <span class="px-mini ${a.status === 'approved' ? 'px-resident' : 'px-player'}">${escapeHtml(statusLabel(a.status))}</span>
        </div>
        <div class="small muted" style="margin-top:4px">
          Ник: <code>${escapeHtml(a.minecraftUsername)}</code> · Discord: ${escapeHtml(a.discordTag)}
        </div>
      </div>`
      )
      .join('');
  } catch {
    box.innerHTML = '<span class="muted">Не удалось загрузить статус проходки.</span>';
  }
}

function syncUserUi(user) {
  currentUser = user;
  const guestBox = document.getElementById('account-guest');
  const authedBox = document.getElementById('account-authed');
  const topBtn = document.getElementById('topbar-auth-btn');

  if (!user) {
    guestBox?.classList.remove('hidden');
    authedBox?.classList.add('hidden');
    if (topBtn) topBtn.textContent = 'Кабинет';
    return;
  }

  guestBox?.classList.add('hidden');
  authedBox?.classList.remove('hidden');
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

  void loadMyPasses();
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
        deviceName: 'Сайт Мох SMP', platform: 'web',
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
        deviceName: 'Сайт Мох SMP', platform: 'web',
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
    statusEl.textContent = 'Настройки профиля сохранены!';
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

// === Pass Selection & Application Form ===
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
    statusEl.textContent = `${res.message} (№ ${res.id.slice(0, 8)})`;
    statusEl.classList.remove('hidden');
    e.target.reset();
    if (currentUser) void loadMyPasses();
  } catch (err) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = err.message;
    statusEl.classList.remove('hidden');
  }
});

// === Public Profile ===
async function renderPublicProfile(username) {
  const card = document.getElementById('profile-card');
  card.innerHTML = '<div class="muted">Загрузка профиля…</div>';
  try {
    const res = await fetch(`/api/v1/public/u/${encodeURIComponent(username)}`);
    if (!res.ok) {
      card.innerHTML = `
        <h2 style="margin-top:0">Профиль @${escapeHtml(username)} скрыт или не найден</h2>
        <p class="muted">По умолчанию профили закрыты. Владелец может открыть страницу в личном кабинете.</p>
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
          ${joined ? `<div class="small muted" style="margin-top:4px">На проекте с ${escapeHtml(joined)}</div>` : ''}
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

// === Standalone Launcher Releases & API Health ===
async function hydrateReleaseLinks() {
  const status = document.getElementById('release-status');
  const winBtn = document.getElementById('btn-win-exe');
  const appImgBtn = document.getElementById('btn-linux-appimage');
  const debBtn = document.getElementById('btn-linux-deb');

  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
    if (!res.ok) throw new Error();
    const rel = await res.json();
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
    if (status && assets.length) status.textContent = `Последний релиз ${rel.tag_name} · файлов: ${assets.length}`;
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
    if (pill && data.status === 'ok') pill.textContent = 'Сервер онлайн';
  } catch {
    if (pill) pill.textContent = 'Сервер офлайн';
  }
}

renderRoute();
void restoreSession();
void hydrateReleaseLinks();
void checkApiHealth();
