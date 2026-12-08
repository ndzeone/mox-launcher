import React from 'react';
import {
  Download,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { DuskLandscape } from '../components/DuskLandscape';
import { formatBytes, formatSpeed, loaderLabel, providerLabel } from '../lib/format';
import type {
  DownloadTask,
  FavoriteServer,
  GameAccount,
  Instance,
  ServerPingResult,
} from '../types';

interface HomePageProps {
  instances: Instance[];
  selectedInstanceId: string | null;
  onSelectInstance: (id: string) => void;
  accounts: GameAccount[];
  activeDownload: DownloadTask | null;
  launching: boolean;
  favoriteServers: FavoriteServer[];
  serverPings: Record<string, ServerPingResult>;
  onCreateFirst: () => void;
  onSelectAccountForInstance: (instanceId: string, accountId: string) => void;
  onConfirmMicrosoftAccount: (account: GameAccount) => void;
  onInstallInstance: (instanceId: string) => void;
  onCancelDownload: (taskId: string) => void;
  onPlayInstance: (instanceId: string, serverAddress?: string) => void;
  onPingServer: (server: FavoriteServer) => void;
  onOpenAccountModal: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  instances,
  selectedInstanceId,
  onSelectInstance,
  accounts,
  activeDownload,
  launching,
  favoriteServers,
  serverPings,
  onCreateFirst,
  onSelectAccountForInstance,
  onConfirmMicrosoftAccount,
  onInstallInstance,
  onCancelDownload,
  onPlayInstance,
  onPingServer,
  onOpenAccountModal,
}) => {
  const hero =
    instances.find((i) => i.id === selectedInstanceId) ?? instances[0] ?? null;
  const others = hero ? instances.filter((i) => i.id !== hero.id) : [];

  const heroAccount =
    accounts.find((a) => a.id === hero?.selectedAccountId) ?? accounts[0] ?? null;

  const isHeroDownloading =
    activeDownload &&
    activeDownload.instanceId === hero?.id &&
    activeDownload.status === 'running';

  const progressPct =
    isHeroDownloading && activeDownload.totalBytes > 0
      ? Math.min(
          100,
          Math.round((activeDownload.downloadedBytes / activeDownload.totalBytes) * 100)
        )
      : 0;

  return (
    <div>
      {/* Hero Card */}
      <section className="hero-card" aria-label="Последняя сборка">
        <div className="hero-art">
          <DuskLandscape />
        </div>
        <div className="hero-gradient" />

        {!hero ? (
          <div className="hero-body">
            <div>
              <h1 className="hero-title">Добро пожаловать в Мох</h1>
              <p className="muted" style={{ margin: 0, maxWidth: 460 }}>
                Минималистичный лаунчер Minecraft с изолированными сборками, общим NDZE ID
                и синхронизацией между устройствами.
              </p>
            </div>
            <div className="hero-controls">
              <button
                type="button"
                className="btn btn-primary btn-play"
                onClick={onCreateFirst}
              >
                <Plus size={18} /> Создать первую сборку
              </button>
            </div>
          </div>
        ) : (
          <div className="hero-body">
            <div>
              <h1 className="hero-title">{hero.name}</h1>
              <div className="hero-meta-row">
                <span className="pill accent">Minecraft {hero.gameVersion}</span>
                <span className="pill">
                  {loaderLabel(hero.loader)}
                  {hero.loaderVersion ? ` ${hero.loaderVersion}` : ''}
                </span>
                <span className="pill">{hero.ramMb} МБ ОЗУ</span>
              </div>
            </div>

            <div className="hero-controls">
              {accounts.length === 0 ? (
                <button type="button" className="btn" onClick={onOpenAccountModal}>
                  Добавить игровой аккаунт
                </button>
              ) : (
                <div className="row" style={{ gap: 8 }}>
                  <select
                    aria-label="Выбранный игровой аккаунт"
                    className="select"
                    value={heroAccount?.id ?? ''}
                    onChange={(e) =>
                      onSelectAccountForInstance(hero.id, e.target.value)
                    }
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.label} ({acc.minecraftUsername} · {providerLabel(acc.provider)})
                      </option>
                    ))}
                  </select>

                  {heroAccount?.provider === 'microsoft' &&
                    !heroAccount.confirmedOnDevice && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ borderColor: 'var(--warning)', color: 'var(--warning)' }}
                        onClick={() => onConfirmMicrosoftAccount(heroAccount)}
                      >
                        <ShieldAlert size={14} /> Подтвердить на этом устройстве
                      </button>
                    )}
                </div>
              )}

              {isHeroDownloading ? (
                <div className="progress-box">
                  <div className="row-between small">
                    <span>{activeDownload.stage}</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => onCancelDownload(activeDownload.id)}
                      title="Отменить загрузку"
                    >
                      <Square size={12} /> Отмена
                    </button>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="row-between small muted">
                    <span>
                      {formatBytes(activeDownload.downloadedBytes)} /{' '}
                      {formatBytes(activeDownload.totalBytes)} ({progressPct}%)
                    </span>
                    <span>{formatSpeed(activeDownload.speedBps)}</span>
                  </div>
                </div>
              ) : hero.installState === 'ready' ? (
                <button
                  type="button"
                  className="btn btn-primary btn-play"
                  disabled={launching}
                  onClick={() => onPlayInstance(hero.id)}
                >
                  <Play size={18} fill="currentColor" />
                  {launching ? 'Запуск…' : 'Играть'}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-play"
                  onClick={() => onInstallInstance(hero.id)}
                >
                  <Download size={18} />
                  {hero.installState === 'error' ? 'Повторить загрузку' : 'Установить и играть'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Other instances */}
      {others.length > 0 && (
        <>
          <div className="row-between" style={{ marginTop: 24, marginBottom: 12 }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              Другие сборки
            </h2>
            <button type="button" className="btn btn-sm" onClick={onCreateFirst}>
              <Plus size={14} /> Новая сборка
            </button>
          </div>
          <div className="compact-grid">
            {others.map((inst) => (
              <button
                key={inst.id}
                type="button"
                className="instance-compact"
                style={{ textAlign: 'left' }}
                onClick={() => onSelectInstance(inst.id)}
              >
                <div className="row-between">
                  <strong style={{ fontSize: 14.5 }}>{inst.name}</strong>
                  <span
                    className={`pill ${inst.installState === 'ready' ? 'accent' : ''}`}
                    style={{ fontSize: 11 }}
                  >
                    {inst.installState === 'ready' ? 'Готова' : 'Не скачана'}
                  </span>
                </div>
                <div className="small muted">
                  Minecraft {inst.gameVersion} · {loaderLabel(inst.loader)}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {/* Favorite servers quick launch */}
      {favoriteServers.length > 0 && hero && (
        <>
          <h2 className="section-title">Избранные серверы</h2>
          <div className="compact-grid">
            {favoriteServers.map((srv) => {
              const ping = serverPings[srv.id];
              return (
                <div key={srv.id} className="card">
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <div className="row" style={{ gap: 7 }}>
                      <Server size={15} color="var(--accent)" />
                      <strong>{srv.name}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onPingServer(srv)}
                      title="Проверить статус"
                    >
                      <RefreshCw size={12} />
                    </button>
                  </div>
                  <div className="small mono muted" style={{ marginBottom: 10 }}>
                    {srv.address}
                  </div>
                  <div className="row-between">
                    <span className="small muted">
                      {!ping
                        ? 'Нажмите обновить'
                        : ping.online
                        ? `${ping.playersOnline ?? 0}/${ping.playersMax ?? 0} · ${ping.latencyMs ?? 0} мс`
                        : 'Недоступен'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={hero.installState !== 'ready' || launching}
                      onClick={() =>
                        onPlayInstance(srv.preferredInstanceId || hero.id, srv.address)
                      }
                    >
                      Зайти
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
