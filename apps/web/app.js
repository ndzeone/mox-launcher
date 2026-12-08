const REPO = 'ndzeone/mox-launcher';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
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
    if (rel.tag_name && badge) {
      badge.textContent = `Релиз ${rel.tag_name}`;
    }
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const exe = assets.find((a) => a.name.endsWith('.exe'));
    const msi = assets.find((a) => a.name.endsWith('.msi'));
    const appImage = assets.find((a) => a.name.endsWith('.AppImage'));
    const deb = assets.find((a) => a.name.endsWith('.deb'));

    if (winBtn && (exe || msi)) {
      winBtn.href = (exe || msi).browser_download_url;
      winBtn.textContent = exe
        ? `Скачать для Windows (.exe)`
        : `Скачать для Windows (.msi)`;
    }
    if (appImgBtn && appImage) {
      appImgBtn.href = appImage.browser_download_url;
    }
    if (debBtn && deb) {
      debBtn.href = deb.browser_download_url;
      debBtn.textContent = 'Скачать .deb (Debian/Ubuntu)';
    }
    if (status && assets.length > 0) {
      status.textContent = `Доступно файлов в релизе ${rel.tag_name}: ${assets.length}.`;
    }
  } catch {
    if (status) {
      status.textContent =
        'Сборка установщиков идёт в GitHub Actions — все готовые файлы появятся по ссылке Релизы.';
    }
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
      pill.textContent = '● Сервер NDZE ID онлайн';
      pill.classList.add('accent');
    }
  } catch {
    if (pill) {
      pill.textContent = 'Сервер NDZE ID запускается…';
    }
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
          в настройках лаунчера Мох.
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
          <h1 style="margin:0;font-size:24px">${escapeHtml(p.displayName)}</h1>
          <div class="muted">@${escapeHtml(p.username)}</div>
          ${joined ? `<div class="small muted" style="margin-top:4px">В Мох с ${escapeHtml(joined)}</div>` : ''}
        </div>
      </div>
      <p style="margin:0">${p.bio ? escapeHtml(p.bio) : '<span class="muted">Описание пока не добавлено.</span>'}</p>
    `;
  } catch {
    card.innerHTML = `
      <h2 style="margin-top:0">Не удалось загрузить профиль</h2>
      <p class="muted">Попробуйте обновить страницу чуть позже.</p>
    `;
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

document.getElementById('profile-search-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('username-input');
  const val = input?.value.trim();
  if (!val) return;
  window.history.pushState({}, '', `/u/${encodeURIComponent(val)}`);
  handleRoute();
});

window.addEventListener('popstate', handleRoute);

handleRoute();
void hydrateReleaseLinks();
void checkApiHealth();
