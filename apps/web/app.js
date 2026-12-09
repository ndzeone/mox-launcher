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
  '/crafts': 'page-crafts',
  '/apply': 'page-apply',
  '/shop': 'page-shop',
  '/passes': 'page-shop',
  '/rules': 'page-rules',
  '/team': 'page-team',
  '/jobs': 'page-jobs',
  '/admin': 'page-admin',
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
    a.classList.toggle('active', r === path || (path === '/passes' && r === '/shop'));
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
    void loadMySessions();
  }
  if (targetId === 'page-team') {
    void loadRoster();
  }
  if (targetId === 'page-admin') {
    void loadAdminDashboard();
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

function donateBadgeMeta(tier) {
  switch (tier) {
    case 'tier3': return { cls: 'px-patron', text: '✦ PATRON · TIER 3' };
    case 'tier2': return { cls: 'px-resident', text: '⌂ RESIDENT · TIER 2' };
    case 'tier1': return { cls: 'px-trusted', text: '🎟️ TIER 1' };
    default: return { cls: 'px-player', text: '● PLAYER' };
  }
}

function passTypeLabel(pt) {
  switch (pt) {
    case 'tier1': return 'Проходка Tier 1 (149 ₽)';
    case 'tier2': return 'Резидент Tier 2 (299 ₽)';
    case 'tier3': return 'Патрон Tier 3 (599 ₽)';
    default: return 'Бесплатная заявка';
  }
}

function statusLabel(st) {
  if (st === 'approved') return 'Одобрена (в вайтлисте)';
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
      box.innerHTML = '<p class="muted" style="margin:0">Заявок и проходок пока нет.</p>';
      return;
    }
    box.innerHTML = list
      .map(
        (a) => `
      <div style="padding:11px 13px;border-radius:11px;background:#0C0E0D;border:1px solid var(--border-strong);margin-bottom:9px">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong>${escapeHtml(passTypeLabel(a.passType))}</strong>
          <span class="px-mini ${a.status === 'approved' ? 'px-resident' : 'px-player'}">${escapeHtml(statusLabel(a.status))}</span>
        </div>
        <div class="small muted" style="margin-top:4px">Ник: <code>${escapeHtml(a.minecraftUsername)}</code> · Discord: ${escapeHtml(a.discordTag)}</div>
      </div>`
      )
      .join('');
  } catch {
    box.innerHTML = '<span class="muted">Не удалось загрузить заявки.</span>';
  }
}

async function loadMySessions() {
  const box = document.getElementById('my-sessions-box');
  if (!box || !currentTokens?.accessToken) return;
  try {
    const data = await apiFetch('/api/v1/me/sessions');
    const list = data.sessions || [];
    if (list.length === 0) {
      box.innerHTML = '<span class="muted">Нет активных сессий.</span>';
      return;
    }
    box.innerHTML = list
      .map(
        (s) => `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;border-radius:10px;background:#0C0E0D;border:1px solid var(--border);margin-bottom:8px">
        <div>
          <strong style="font-size:13px">${escapeHtml(s.deviceName)}</strong>
          <div class="small muted">${escapeHtml(s.platform)}${s.isCurrent ? ' · текущее' : ''}</div>
        </div>
        ${
          s.isCurrent
            ? '<span class="px-mini px-resident">АКТИВНА</span>'
            : `<button type="button" class="btn btn-sm btn-danger" data-revoke-sid="${escapeHtml(s.id)}">Завершить</button>`
        }
      </div>`
      )
      .join('');

    box.querySelectorAll('[data-revoke-sid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sid = btn.getAttribute('data-revoke-sid');
        await apiFetch(`/api/v1/me/sessions/${sid}`, { method: 'DELETE' });
        void loadMySessions();
      });
    });
  } catch {
    box.innerHTML = '<span class="muted">Не удалось загрузить сессии.</span>';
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

  const headImg = document.getElementById('cab-mc-head');
  if (headImg) {
    if (user.minecraftNick) {
      headImg.src = `https://mc-heads.net/avatar/${encodeURIComponent(user.minecraftNick)}/64`;
      headImg.classList.remove('hidden');
    } else {
      headImg.classList.add('hidden');
    }
  }

  const badge = donateBadgeMeta(user.donateTier);
  const badgeEl = document.getElementById('cab-donate-badge');
  if (badgeEl) {
    badgeEl.className = `px-mini ${badge.cls}`;
    badgeEl.textContent = badge.text;
  }

  document.getElementById('cab-display-title').textContent = `${user.displayName} (@${user.username})`;
  document.getElementById('cab-email-sub').textContent = user.email;
  document.getElementById('cab-mood-preview').textContent = user.statusMood
    ? `«${user.statusMood}»${user.playStyle ? ` · ${user.playStyle}` : ''}`
    : user.playStyle || '';

  document.getElementById('cab-display').value = user.displayName || '';
  document.getElementById('cab-username').value = user.username || '';
  document.getElementById('cab-mc-nick').value = user.minecraftNick || '';
  document.getElementById('cab-playstyle').value = user.playStyle || '';
  document.getElementById('cab-mood').value = user.statusMood || '';
  document.getElementById('cab-anime').value = user.favoriteAnime || '';
  document.getElementById('cab-bio').value = user.bio || '';
  document.getElementById('cab-soc-discord').value = user.socials?.discord || '';
  document.getElementById('cab-soc-twitch').value = user.socials?.twitch || '';
  document.getElementById('cab-soc-youtube').value = user.socials?.youtube || '';
  document.getElementById('cab-soc-telegram').value = user.socials?.telegram || '';
  document.getElementById('cab-public').checked = Boolean(user.isPublic);

  const pubLink = document.getElementById('cab-public-link');
  if (pubLink) {
    pubLink.href = `/u/${user.username}`;
    pubLink.setAttribute('data-route', `/u/${user.username}`);
    pubLink.textContent = `/u/${user.username}`;
  }

  void loadMyPasses();
  void loadMySessions();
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

// Auth tabs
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
      body: JSON.stringify({ email, password, username, displayName, deviceName: 'Сайт Мох SMP', platform: 'web' }),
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
        deviceName: 'Сайт Мох SMP',
        platform: 'web',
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
        minecraftNick: document.getElementById('cab-mc-nick').value.trim(),
        playStyle: document.getElementById('cab-playstyle').value,
        statusMood: document.getElementById('cab-mood').value.trim(),
        favoriteAnime: document.getElementById('cab-anime').value.trim(),
        bio: document.getElementById('cab-bio').value.trim(),
        socialDiscord: document.getElementById('cab-soc-discord').value.trim(),
        socialTwitch: document.getElementById('cab-soc-twitch').value.trim(),
        socialYoutube: document.getElementById('cab-soc-youtube').value.trim(),
        socialTelegram: document.getElementById('cab-soc-telegram').value.trim(),
        isPublic: document.getElementById('cab-public').checked,
      }),
    });
    syncUserUi(updated);
    statusEl.style.color = 'var(--accent)';
    statusEl.textContent = 'Профиль, скин и соцсети сохранены!';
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

document.getElementById('cab-copy-profile-btn')?.addEventListener('click', async () => {
  if (!currentUser) return;
  await navigator.clipboard.writeText(`${window.location.origin}/u/${currentUser.username}`);
  const b = document.getElementById('cab-copy-profile-btn');
  if (b) { b.textContent = 'Ссылка скопирована!'; setTimeout(() => (b.textContent = 'Скопировать /u/'), 1800); }
});

document.getElementById('cab-copy-ip-btn')?.addEventListener('click', async () => {
  await navigator.clipboard.writeText('mox.ndze.fun');
  const b = document.getElementById('cab-copy-ip-btn');
  if (b) { b.textContent = 'Скопировано!'; setTimeout(() => (b.textContent = 'Скопировать адрес сервера'), 1800); }
});

// === Free Application Form (/apply) ===
document.getElementById('free-apply-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('free-app-status');
  statusEl.classList.add('hidden');
  try {
    const ageRaw = document.getElementById('free-age').value;
    const res = await apiFetch('/api/v1/applications', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUsername: document.getElementById('free-nick').value.trim(),
        discordTag: document.getElementById('free-discord').value.trim(),
        age: ageRaw ? Number(ageRaw) : undefined,
        passType: 'free_application',
        aboutText: document.getElementById('free-about').value.trim(),
        plansText: document.getElementById('free-plans').value.trim(),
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

// === Paid Shop Order Form (/shop) ===
document.querySelectorAll('[data-select-shop]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const val = btn.getAttribute('data-select-shop');
    const sel = document.getElementById('shop-tier');
    if (sel && val) sel.value = val;
    document.getElementById('shop-order-block')?.scrollIntoView({ behavior: 'smooth' });
    document.getElementById('shop-nick')?.focus();
  });
});

document.getElementById('shop-order-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('shop-order-status');
  statusEl.classList.add('hidden');
  try {
    const itemId = document.getElementById('shop-tier').value;
    const minecraftUsername = document.getElementById('shop-nick').value.trim();
    const discordTag = document.getElementById('shop-discord').value.trim();
    const comment = document.getElementById('shop-comment').value.trim();

    const payRes = await apiFetch('/api/v1/payments/tbank/init', {
      method: 'POST',
      body: JSON.stringify({ itemId, minecraftUsername, discordTag }),
    });

    if (payRes.mode === 'tbank_tpay' && payRes.paymentUrl) {
      window.location.href = payRes.paymentUrl;
      return;
    }

    // Fallback: also create application entry so admin sees it in Discord & /admin
    if (['tier1', 'tier2', 'tier3'].includes(itemId)) {
      await apiFetch('/api/v1/applications', {
        method: 'POST',
        body: JSON.stringify({
          minecraftUsername,
          discordTag,
          passType: itemId,
          aboutText: `Заказ ${payRes.orderCode} (${passTypeLabel(itemId)})`,
          plansText: comment,
        }),
      }).catch(() => {});
    }

    statusEl.style.color = 'var(--accent)';
    statusEl.textContent = `${payRes.message} (Заказ ${payRes.orderCode})`;
    statusEl.classList.remove('hidden');
    e.target.reset();
    if (currentUser) void loadMyPasses();
  } catch (err) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = err.message;
    statusEl.classList.remove('hidden');
  }
});

// === Team & Players Roster (/team) ===
async function loadRoster() {
  const teamGrid = document.getElementById('roster-team-grid');
  const playersGrid = document.getElementById('roster-players-grid');
  if (!teamGrid || !playersGrid) return;
  try {
    const data = await apiFetch('/api/v1/roster');
    teamGrid.innerHTML = (data.team || [])
      .map(
        (m) => `
      <article class="bento-card">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
          <img src="https://mc-heads.net/avatar/${encodeURIComponent(m.mc)}/64" class="mc-head-badge" alt="${escapeHtml(m.name)}" />
          <div>
            <strong style="font-size:16px">${escapeHtml(m.name)}</strong>
            <div style="margin-top:4px"><span class="px-mini ${escapeHtml(m.badge)}">${escapeHtml(m.role)}</span></div>
          </div>
        </div>
        <p class="muted small">${escapeHtml(m.desc)}</p>
      </article>`
      )
      .join('');

    const players = data.players || [];
    if (players.length === 0) {
      playersGrid.innerHTML = '<div class="muted">Пока нет одобренных заявок — стань первым на /apply!</div>';
      return;
    }
    playersGrid.innerHTML = players
      .map(
        (p) => `
      <article class="bento-card" style="display:flex;align-items:center;gap:12px;padding:16px">
        <img src="https://mc-heads.net/avatar/${encodeURIComponent(p.minecraftUsername)}/48" class="mc-head-badge" style="width:42px;height:42px" alt="${escapeHtml(p.minecraftUsername)}" />
        <div>
          <strong>${escapeHtml(p.minecraftUsername)}</strong>
          <div class="small muted">${escapeHtml(passTypeLabel(p.passType))}</div>
        </div>
      </article>`
      )
      .join('');
  } catch {
    playersGrid.innerHTML = '<div class="muted">Не удалось загрузить список участников.</div>';
  }
}

// === Jobs Form (/jobs) ===
document.getElementById('job-apply-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById('job-status');
  statusEl.classList.add('hidden');
  try {
    const ageRaw = document.getElementById('job-age').value;
    const res = await apiFetch('/api/v1/jobs', {
      method: 'POST',
      body: JSON.stringify({
        roleWanted: document.getElementById('job-role').value,
        minecraftUsername: document.getElementById('job-nick').value.trim(),
        discordTag: document.getElementById('job-discord').value.trim(),
        age: ageRaw ? Number(ageRaw) : undefined,
        experienceText: document.getElementById('job-exp').value.trim(),
        portfolioUrl: document.getElementById('job-port').value.trim(),
      }),
    });
    statusEl.style.color = 'var(--accent)';
    statusEl.textContent = `${res.message} (№ ${res.id.slice(0, 8)})`;
    statusEl.classList.remove('hidden');
    e.target.reset();
  } catch (err) {
    statusEl.style.color = 'var(--danger)';
    statusEl.textContent = err.message;
    statusEl.classList.remove('hidden');
  }
});

// === Admin Panel (/admin) ===
async function loadAdminDashboard() {
  const guard = document.getElementById('admin-guard-msg');
  const dash = document.getElementById('admin-dashboard');
  try {
    const data = await apiFetch('/api/v1/admin/overview');
    guard?.classList.add('hidden');
    dash?.classList.remove('hidden');

    document.getElementById('adm-stat-users').textContent = String(data.stats.users);
    document.getElementById('adm-stat-apps').textContent = String(data.stats.pendingApps);
    document.getElementById('adm-stat-jobs').textContent = `${data.stats.pendingJobs} / ${data.stats.ordersCount}`;

    const appsEl = document.getElementById('adm-apps-list');
    appsEl.innerHTML = (data.applications || [])
      .map(
        (a) => `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px;border-radius:12px;background:#0C0E0D;border:1px solid var(--border);margin-bottom:8px">
        <div>
          <strong>${escapeHtml(a.minecraft_username)}</strong> <span class="muted small">(${escapeHtml(a.discord_tag)}) · ${escapeHtml(passTypeLabel(a.pass_type))}</span>
          <div class="small muted">${escapeHtml(a.about_text).slice(0, 140)}</div>
        </div>
        <div class="cta-group">
          <span class="px-mini ${a.status === 'approved' ? 'px-resident' : a.status === 'rejected' ? 'px-owner' : 'px-player'}">${escapeHtml(a.status)}</span>
          ${
            a.status === 'pending'
              ? `<button type="button" class="btn btn-sm btn-primary" data-adm-app="${escapeHtml(a.id)}" data-st="approved">Принять</button>
                 <button type="button" class="btn btn-sm btn-danger" data-adm-app="${escapeHtml(a.id)}" data-st="rejected">Отклонить</button>`
              : ''
          }
        </div>
      </div>`
      )
      .join('') || '<div class="muted small">Заявок пока нет.</div>';

    appsEl.querySelectorAll('[data-adm-app]').forEach((b) => {
      b.addEventListener('click', async () => {
        await apiFetch(`/api/v1/admin/applications/${b.getAttribute('data-adm-app')}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: b.getAttribute('data-st') }),
        });
        void loadAdminDashboard();
      });
    });

    const jobsEl = document.getElementById('adm-jobs-list');
    jobsEl.innerHTML = (data.jobs || [])
      .map(
        (j) => `
      <div style="padding:11px;border-radius:11px;background:#0C0E0D;border:1px solid var(--border);margin-bottom:8px">
        <strong>${escapeHtml(j.role_wanted)}</strong> · ${escapeHtml(j.minecraft_username)} (${escapeHtml(j.discord_tag)})
        <div class="small muted">${escapeHtml(j.experience_text).slice(0, 150)}</div>
      </div>`
      )
      .join('') || '<div class="muted small">Анкет на работу пока нет.</div>';

    const ordersEl = document.getElementById('adm-orders-list');
    ordersEl.innerHTML = (data.orders || [])
      .map(
        (o) => `
      <div style="padding:11px;border-radius:11px;background:#0C0E0D;border:1px solid var(--border);margin-bottom:8px">
        <strong>${escapeHtml(o.order_code)}</strong> · ${escapeHtml(o.item_title)} — <strong>${escapeHtml(o.amount_rub)} ₽</strong>
        <div class="small muted">${escapeHtml(o.minecraft_username)} (${escapeHtml(o.discord_tag)}) · статус: ${escapeHtml(o.status)}</div>
      </div>`
      )
      .join('') || '<div class="muted small">Заказов пока нет.</div>';
  } catch {
    dash?.classList.add('hidden');
    guard?.classList.remove('hidden');
  }
}

// === Public Profile (/u/:username) ===
async function renderPublicProfile(username) {
  const card = document.getElementById('profile-card');
  card.innerHTML = '<div class="muted">Загрузка профиля…</div>';
  try {
    const res = await fetch(`/api/v1/public/u/${encodeURIComponent(username)}`);
    if (!res.ok) {
      card.innerHTML = `<h2 style="margin-top:0">Профиль @${escapeHtml(username)} скрыт или не найден</h2><p class="muted">По умолчанию профили закрыты. Владелец может открыть страницу в кабинете.</p>`;
      return;
    }
    const p = await res.json();
    const initial = (p.displayName || p.username || 'N').slice(0, 1).toUpperCase();
    const badge = donateBadgeMeta(p.donateTier);
    const joined = p.createdAt
      ? new Date(p.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' })
      : '';

    const socialBadges = [];
    if (p.socials?.discord) socialBadges.push(`<span class="px-mini px-dev">Discord: ${escapeHtml(p.socials.discord)}</span>`);
    if (p.socials?.twitch) socialBadges.push(`<a href="${escapeHtml(p.socials.twitch)}" target="_blank" rel="noreferrer" class="px-mini px-patron">Twitch</a>`);
    if (p.socials?.youtube) socialBadges.push(`<a href="${escapeHtml(p.socials.youtube)}" target="_blank" rel="noreferrer" class="px-mini px-owner">YouTube</a>`);
    if (p.socials?.telegram) socialBadges.push(`<span class="px-mini px-trusted">TG: ${escapeHtml(p.socials.telegram)}</span>`);

    card.innerHTML = `
      <div class="profile-header">
        <div class="profile-avatar">
          ${p.avatarUrl ? `<img src="${escapeHtml(p.avatarUrl)}" alt="${escapeHtml(p.displayName)}" />` : `<span>${escapeHtml(initial)}</span>`}
        </div>
        ${p.minecraftNick ? `<img src="https://mc-heads.net/avatar/${encodeURIComponent(p.minecraftNick)}/64" class="mc-head-badge" alt="${escapeHtml(p.minecraftNick)}" />` : ''}
        <div>
          <h1 style="margin:0;font-size:26px">${escapeHtml(p.displayName)}</h1>
          <div class="muted">@${escapeHtml(p.username)}${p.minecraftNick ? ` · MC: ${escapeHtml(p.minecraftNick)}` : ''}</div>
          ${joined ? `<div class="small muted" style="margin-top:4px">На проекте с ${escapeHtml(joined)}</div>` : ''}
        </div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <span class="px-mini ${badge.cls}">${badge.text}</span>
        ${p.playStyle ? `<span class="px-mini px-admin">${escapeHtml(p.playStyle)}</span>` : ''}
        ${p.favoriteAnime ? `<span class="px-mini px-booster">★ ${escapeHtml(p.favoriteAnime)}</span>` : ''}
      </div>

      ${p.statusMood ? `<p style="color:var(--accent);margin:0 0 10px">«${escapeHtml(p.statusMood)}»</p>` : ''}
      <p style="margin:0 0 16px">${p.bio ? escapeHtml(p.bio) : '<span class="muted">Описание пока не добавлено.</span>'}</p>
      ${socialBadges.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${socialBadges.join('')}</div>` : ''}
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
    if (debBtn && deb) { debBtn.href = deb.browser_download_url; debBtn.textContent = 'Linux (.deb)'; }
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
