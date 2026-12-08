import React, { useState } from 'react';
import {
  Camera,
  Cloud,
  Cpu,
  Download,
  FolderOpen,
  Laptop,
  LogOut,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  User,
} from 'lucide-react';
import { formatDateTime, providerLabel } from '../lib/format';
import { desktop } from '../lib/tauri';
import type {
  DeviceInfo,
  DeviceSession,
  FavoriteServer,
  GameAccount,
  JavaInstallation,
  NdzeUser,
  ServerPingResult,
} from '../types';

interface SettingsPageProps {
  user: NdzeUser | null;
  sessions: DeviceSession[];
  accounts: GameAccount[];
  javaList: JavaInstallation[];
  deviceInfo: DeviceInfo | null;
  favoriteServers: FavoriteServer[];
  serverPings: Record<string, ServerPingResult>;
  apiUrl: string;
  onChangeApiUrl: (url: string) => void;
  onOpenAuth: () => void;
  onOpenAvatarCrop: () => void;
  onOpenAddAccount: () => void;
  onUpdateProfile: (patch: {
    username?: string;
    displayName?: string;
    bio?: string;
    isPublic?: boolean;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRevokeSession: (id: string) => Promise<void>;
  onDeleteGameAccount: (id: string) => Promise<void>;
  onConfirmMicrosoftAccount: (acc: GameAccount) => Promise<void>;
  onRefreshJava: () => Promise<void>;
  onAddFavoriteServer: (name: string, address: string) => Promise<void>;
  onDeleteFavoriteServer: (id: string) => Promise<void>;
  onPingServer: (srv: FavoriteServer) => Promise<void>;
  notify: (msg: string, isError?: boolean) => void;
}

type SettingsTab = 'profile' | 'sessions' | 'accounts' | 'java' | 'servers';

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  sessions,
  accounts,
  javaList,
  deviceInfo,
  favoriteServers,
  serverPings,
  apiUrl,
  onChangeApiUrl,
  onOpenAuth,
  onOpenAvatarCrop,
  onOpenAddAccount,
  onUpdateProfile,
  onLogout,
  onSyncNow,
  onRevokeSession,
  onDeleteGameAccount,
  onConfirmMicrosoftAccount,
  onRefreshJava,
  onAddFavoriteServer,
  onDeleteFavoriteServer,
  onPingServer,
  notify,
}) => {
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [isPublic, setIsPublic] = useState(user?.isPublic ?? false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);
  const [msClientId, setMsClientId] = useState('');
  const [srvName, setSrvName] = useState('');
  const [srvAddr, setSrvAddr] = useState('');

  React.useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setUsername(user.username);
      setBio(user.bio);
      setIsPublic(user.isPublic);
    }
  }, [user]);

  React.useEffect(() => {
    desktop
      .getLocalSetting('ms_client_id')
      .then((v) => setMsClientId(v ?? ''))
      .catch(() => {});
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onUpdateProfile({ displayName, username, bio, isPublic });
      notify('Профиль NDZE ID обновлён.');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDownloadJava = async (major: number) => {
    setDownloadingJava(major);
    try {
      await desktop.downloadJavaRuntime(major);
      await onRefreshJava();
      notify(`Adoptium Temurin Java ${major} установлена.`);
    } catch (err) {
      notify(String(err), true);
    } finally {
      setDownloadingJava(null);
    }
  };

  const handlePickManualJava = async () => {
    try {
      const p = await desktop.pickFile('Укажите исполняемый файл java');
      if (!p) return;
      const info = await desktop.probeJavaPath(p);
      notify(`Проверена Java ${info.majorVersion}: ${info.path}`);
    } catch (err) {
      notify(String(err), true);
    }
  };

  const handleSaveMsClientId = async () => {
    await desktop.setLocalSetting('ms_client_id', msClientId.trim());
    notify('Microsoft Client ID сохранён локально.');
  };

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvName.trim() || !srvAddr.trim()) return;
    await onAddFavoriteServer(srvName.trim(), srvAddr.trim());
    setSrvName('');
    setSrvAddr('');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Настройки</h1>
          <p className="page-subtitle">
            NDZE ID, активные устройства, игровые аккаунты, Java и избранные серверы
          </p>
        </div>
      </div>

      <div className="tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'profile' ? 'active' : ''}`}
          onClick={() => setTab('profile')}
        >
          <User size={14} /> Профиль NDZE ID
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'sessions' ? 'active' : ''}`}
          onClick={() => setTab('sessions')}
        >
          <Laptop size={14} /> Устройства ({sessions.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'accounts' ? 'active' : ''}`}
          onClick={() => setTab('accounts')}
        >
          Игровые аккаунты ({accounts.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'java' ? 'active' : ''}`}
          onClick={() => setTab('java')}
        >
          <Cpu size={14} /> Java и интеграции
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'servers' ? 'active' : ''}`}
          onClick={() => setTab('servers')}
        >
          <Server size={14} /> Серверы ({favoriteServers.length})
        </button>
      </div>

      {tab === 'profile' && (
        <div className="card">
          {!user ? (
            <div style={{ padding: 12 }}>
              <h3 style={{ marginTop: 0 }}>Войдите в NDZE ID</h3>
              <p className="muted">
                Единая учётная запись синхронизирует ваш аватар, список игровых аккаунтов,
                избранные серверы и метаданные сборок между ПК и ноутбуком.
              </p>
              <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
                Войти или зарегистрироваться
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile}>
              <div className="row-between" style={{ marginBottom: 18 }}>
                <div className="row" style={{ gap: 14 }}>
                  <div
                    className="avatar-circle"
                    style={{ width: 64, height: 64, fontSize: 22 }}
                  >
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt={user.displayName} />
                    ) : (
                      <span>{user.displayName.slice(0, 1).toUpperCase()}</span>
                    )}
                  </div>
                  <div>
                    <strong style={{ fontSize: 16 }}>{user.displayName}</strong>
                    <div className="small muted">{user.email}</div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginTop: 6 }}
                      onClick={onOpenAvatarCrop}
                    >
                      <Camera size={13} /> Сменить аватар
                    </button>
                  </div>
                </div>

                <div className="row">
                  <button type="button" className="btn" onClick={onSyncNow}>
                    <Cloud size={14} /> Синхронизировать
                  </button>
                  <button type="button" className="btn btn-danger" onClick={onLogout}>
                    <LogOut size={14} /> Выйти
                  </button>
                </div>
              </div>

              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="prof-display">Отображаемое имя</label>
                  <input
                    id="prof-display"
                    className="input"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="prof-user">Уникальный username</label>
                  <input
                    id="prof-user"
                    className="input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="prof-bio">Короткое описание</label>
                <textarea
                  id="prof-bio"
                  rows={2}
                  className="textarea"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Например: играю в ваниль и Fabric с друзьями"
                />
              </div>

              <div className="card" style={{ background: '#131614', marginBottom: 14 }}>
                <label className="row" style={{ cursor: 'pointer', gap: 10 }}>
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                  />
                  <span>
                    <strong>Публичный профиль (/u/{username || user.username})</strong>
                    <div className="small muted">
                      По умолчанию профиль закрыт. Если включить, публичный API покажет только
                      username, имя, аватар и описание. Почта, устройства и привязанные аккаунты
                      всегда скрыты.
                    </div>
                  </span>
                </label>
              </div>

              <button type="submit" className="btn btn-primary">
                Сохранить профиль
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'sessions' && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Активные устройства</h3>
            {deviceInfo && (
              <span className="pill">
                Текущее: {deviceInfo.deviceName} ({deviceInfo.platform})
              </span>
            )}
          </div>
          {sessions.length === 0 ? (
            <p className="muted small">Войдите в NDZE ID, чтобы управлять активными сессиями.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sessions.map((s) => (
                <div key={s.id} className="row-between card" style={{ padding: 12, background: '#131614' }}>
                  <div>
                    <strong>{s.deviceName}</strong>{' '}
                    <span className="pill" style={{ marginLeft: 6 }}>
                      {s.platform}
                    </span>
                    {s.isCurrent && (
                      <span className="pill accent" style={{ marginLeft: 6 }}>
                        Это устройство
                      </span>
                    )}
                    <div className="small muted" style={{ marginTop: 4 }}>
                      Последняя активность: {formatDateTime(s.lastActiveAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => onRevokeSession(s.id)}
                  >
                    Завершить сессию
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'accounts' && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 14 }}>
            <h3 style={{ margin: 0 }}>Игровые аккаунты</h3>
            <button type="button" className="btn btn-primary" onClick={onOpenAddAccount}>
              <Plus size={15} /> Добавить аккаунт
            </button>
          </div>

          {accounts.length === 0 ? (
            <p className="muted small">
              Добавьте официальный аккаунт Microsoft или локальный профиль по нику.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {accounts.map((acc) => (
                <div key={acc.id} className="row-between card" style={{ padding: 12, background: '#131614' }}>
                  <div>
                    <strong>{acc.label}</strong>{' '}
                    <span className="pill" style={{ marginLeft: 6 }}>
                      {providerLabel(acc.provider)}
                    </span>
                    <div className="small muted mono" style={{ marginTop: 4 }}>
                      {acc.minecraftUsername} · {acc.minecraftUuid}
                    </div>
                  </div>
                  <div className="row">
                    {acc.provider === 'microsoft' && !acc.confirmedOnDevice && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ borderColor: 'var(--warning)', color: 'var(--warning)' }}
                        onClick={() => onConfirmMicrosoftAccount(acc)}
                      >
                        <ShieldAlert size={13} /> Подтвердить на этом устройстве
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => onDeleteGameAccount(acc.id)}
                      aria-label="Удалить аккаунт"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'java' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Установленные версии Java</h3>
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={handlePickManualJava}>
                  <FolderOpen size={14} /> Проверить путь вручную
                </button>
                <button type="button" className="btn btn-sm" onClick={onRefreshJava}>
                  <RefreshCw size={14} /> Обновить
                </button>
              </div>
            </div>

            {javaList.length === 0 ? (
              <p className="muted small">
                Установленная Java не найдена. Скачайте официальный Adoptium Temurin одним кликом:
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                {javaList.map((j) => (
                  <div key={j.path} className="row-between small" style={{ padding: '8px 10px', background: '#131614', borderRadius: 8 }}>
                    <div>
                      <span className="pill accent" style={{ marginRight: 8 }}>
                        Java {j.majorVersion}
                      </span>
                      <span className="mono">{j.path}</span>
                    </div>
                    <span className="muted">{j.source}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="row" style={{ flexWrap: 'wrap' }}>
              {[21, 17, 8].map((ver) => (
                <button
                  key={ver}
                  type="button"
                  className="btn"
                  disabled={downloadingJava !== null}
                  onClick={() => handleDownloadJava(ver)}
                >
                  <Download size={14} />
                  {downloadingJava === ver
                    ? `Загрузка Java ${ver}…`
                    : `Скачать Temurin Java ${ver}`}
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Сервер NDZE ID и Microsoft OAuth</h3>
            <div className="field">
              <label htmlFor="set-api-url">URL сервера NDZE ID</label>
              <input
                id="set-api-url"
                className="input mono"
                value={apiUrl}
                onChange={(e) => onChangeApiUrl(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="set-ms-cid">Microsoft Entra Client ID (для входа в Minecraft Java)</label>
              <div className="row">
                <input
                  id="set-ms-cid"
                  className="input mono"
                  style={{ flex: 1 }}
                  value={msClientId}
                  onChange={(e) => setMsClientId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                />
                <button type="button" className="btn" onClick={handleSaveMsClientId}>
                  Сохранить
                </button>
              </div>
            </div>
            {deviceInfo && (
              <div className="small muted mono">
                Локальная папка данных Мох: {deviceInfo.dataDir}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'servers' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Избранные серверы</h3>
          <form onSubmit={handleAddServer} className="row" style={{ marginBottom: 14 }}>
            <input
              className="input"
              placeholder="Название (например, Наш мир)"
              value={srvName}
              onChange={(e) => setSrvName(e.target.value)}
            />
            <input
              className="input mono"
              style={{ flex: 1 }}
              placeholder="Адрес (mc.example.org:25565)"
              value={srvAddr}
              onChange={(e) => setSrvAddr(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              <Plus size={15} /> Добавить
            </button>
          </form>

          {favoriteServers.length === 0 ? (
            <p className="muted small">Список избранных серверов пуст.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {favoriteServers.map((srv) => {
                const p = serverPings[srv.id];
                return (
                  <div key={srv.id} className="row-between card" style={{ padding: 12, background: '#131614' }}>
                    <div>
                      <strong>{srv.name}</strong>{' '}
                      <span className="small mono muted">{srv.address}</span>
                      <div className="small muted" style={{ marginTop: 3 }}>
                        {!p
                          ? 'Статус не проверен'
                          : p.online
                          ? `Онлайн · ${p.playersOnline ?? 0}/${p.playersMax ?? 0} игроков · ${p.latencyMs ?? 0} мс`
                          : `Недоступен (${p.error ?? 'ошибка'})`}
                      </div>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onPingServer(srv)}
                      >
                        <RefreshCw size={13} /> Пинг
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => onDeleteFavoriteServer(srv.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
