import React, { useEffect, useState } from 'react';
import {
  Archive,
  Download,
  FileUp,
  HardDrive,
  Package,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatDateTime, loaderLabel } from '../lib/format';
import { desktop } from '../lib/tauri';
import type {
  InstalledMod,
  Instance,
  JavaInstallation,
  ModrinthHit,
  ModrinthInstallPlan,
  SystemMemoryInfo,
  WorldBackupInfo,
  WorldInfo,
} from '../types';

interface InstancesPageProps {
  instances: Instance[];
  selectedInstanceId: string | null;
  onSelectInstance: (id: string) => void;
  memoryInfo: SystemMemoryInfo;
  javaList: JavaInstallation[];
  onOpenCreate: () => void;
  onOpenImport: () => void;
  onUpdateInstance: (patch: {
    id: string;
    name?: string;
    javaPath?: string | null;
    ramMb?: number;
    windowWidth?: number;
    windowHeight?: number;
    jvmArgs?: string;
  }) => Promise<void>;
  onDeleteInstance: (id: string) => Promise<void>;
  onInstallInstance: (id: string) => void;
  onPlayInstance: (id: string) => void;
  notify: (msg: string, isError?: boolean) => void;
}

type DetailTab = 'overview' | 'mods' | 'worlds' | 'performance';

export const InstancesPage: React.FC<InstancesPageProps> = ({
  instances,
  selectedInstanceId,
  onSelectInstance,
  memoryInfo,
  javaList,
  onOpenCreate,
  onOpenImport,
  onUpdateInstance,
  onDeleteInstance,
  onInstallInstance,
  onPlayInstance,
  notify,
}) => {
  const active =
    instances.find((i) => i.id === selectedInstanceId) ?? instances[0] ?? null;
  const [tab, setTab] = useState<DetailTab>('overview');

  // Modrinth state
  const [modQuery, setModQuery] = useState('');
  const [modResults, setModResults] = useState<ModrinthHit[]>([]);
  const [installedMods, setInstalledMods] = useState<InstalledMod[]>([]);
  const [pendingPlan, setPendingPlan] = useState<ModrinthInstallPlan | null>(null);
  const [busyMods, setBusyMods] = useState(false);

  // Worlds & Backups state
  const [worlds, setWorlds] = useState<WorldInfo[]>([]);
  const [backups, setBackups] = useState<WorldBackupInfo[]>([]);
  const [busyWorlds, setBusyWorlds] = useState(false);

  // Performance state
  const [ramMb, setRamMb] = useState(active?.ramMb ?? 3072);
  const [winW, setWinW] = useState(active?.windowWidth ?? 1280);
  const [winH, setWinH] = useState(active?.windowHeight ?? 720);
  const [jvmArgs, setJvmArgs] = useState(active?.jvmArgs ?? '');
  const [javaPath, setJavaPath] = useState(active?.javaPath ?? '');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (!active) return;
    setRamMb(active.ramMb);
    setWinW(active.windowWidth);
    setWinH(active.windowHeight);
    setJvmArgs(active.jvmArgs);
    setJavaPath(active.javaPath ?? '');
    setPendingPlan(null);
    if (tab === 'mods') {
      desktop.listInstalledMods(active.id).then(setInstalledMods).catch(() => {});
    }
    if (tab === 'worlds') {
      desktop.listWorlds(active.id).then(setWorlds).catch(() => {});
      desktop.listWorldBackups(active.id).then(setBackups).catch(() => {});
    }
  }, [active?.id, tab]);

  const handleSearchMods = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    setBusyMods(true);
    try {
      const hits = await desktop.searchModrinthMods(
        modQuery.trim(),
        active.gameVersion,
        active.loader
      );
      setModResults(hits);
    } catch (err) {
      notify(String(err), true);
    } finally {
      setBusyMods(false);
    }
  };

  const handlePreviewModDeps = async (projectId: string) => {
    if (!active) return;
    setBusyMods(true);
    try {
      const plan = await desktop.getModrinthInstallPlan(
        projectId,
        active.gameVersion,
        active.loader
      );
      setPendingPlan(plan);
    } catch (err) {
      notify(String(err), true);
    } finally {
      setBusyMods(false);
    }
  };

  const handleInstallMod = async (projectId: string) => {
    if (!active) return;
    setBusyMods(true);
    try {
      const files = await desktop.installModrinthMod(active.id, projectId);
      notify(`Установлено файлов модов: ${files.length}`);
      setPendingPlan(null);
      const list = await desktop.listInstalledMods(active.id);
      setInstalledMods(list);
    } catch (err) {
      notify(String(err), true);
    } finally {
      setBusyMods(false);
    }
  };

  const handleVerify = async () => {
    if (!active) return;
    setVerifying(true);
    try {
      const rep = await desktop.verifyAndRepairInstance(active.id);
      notify(rep.message);
    } catch (err) {
      notify(String(err), true);
    } finally {
      setVerifying(false);
    }
  };

  const handleExportMrpack = async () => {
    if (!active) return;
    try {
      const outPath = await desktop.pickSaveFile(
        'Экспорт .mrpack',
        `${active.name}.mrpack`,
        ['mrpack']
      );
      if (!outPath) return;
      const count = await desktop.exportMrpackFile(active.id, outPath);
      notify(`Сборка экспортирована в .mrpack (файлов: ${count}, без сессий и ключей).`);
    } catch (err) {
      notify(String(err), true);
    }
  };

  const handleBackupWorld = async (worldName: string, reason?: string) => {
    if (!active) return;
    setBusyWorlds(true);
    try {
      await desktop.createWorldBackup(active.id, worldName, reason);
      notify(`Резервная копия мира «${worldName}» создана.`);
      setBackups(await desktop.listWorldBackups(active.id));
    } catch (err) {
      notify(String(err), true);
    } finally {
      setBusyWorlds(false);
    }
  };

  const handleRestoreBackup = async (b: WorldBackupInfo) => {
    if (!active) return;
    setBusyWorlds(true);
    try {
      await desktop.restoreWorldBackup(active.id, b.filename, b.worldName);
      notify(`Мир «${b.worldName}» восстановлен (текущая версия предварительно сохранена).`);
      setBackups(await desktop.listWorldBackups(active.id));
    } catch (err) {
      notify(String(err), true);
    } finally {
      setBusyWorlds(false);
    }
  };

  const handleSavePerformance = async () => {
    if (!active) return;
    await onUpdateInstance({
      id: active.id,
      ramMb,
      windowWidth: winW,
      windowHeight: winH,
      jvmArgs,
      javaPath: javaPath.trim() || null,
    });
    notify('Настройки производительности сохранены.');
  };

  const handleResetPerformance = async () => {
    if (!active) return;
    const defRam = memoryInfo.recommendedMb || 3072;
    const defArgs = '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions';
    setRamMb(defRam);
    setWinW(1280);
    setWinH(720);
    setJvmArgs(defArgs);
    setJavaPath('');
    await onUpdateInstance({
      id: active.id,
      ramMb: defRam,
      windowWidth: 1280,
      windowHeight: 720,
      jvmArgs: defArgs,
      javaPath: null,
    });
    notify('Сброшено к рабочим значениям.');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Сборки</h1>
          <p className="page-subtitle">
            Изолированные профили игры со своими модами, мирами и параметрами запуска
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={onOpenImport}>
            <FileUp size={15} /> Импорт .mrpack
          </button>
          <button type="button" className="btn btn-primary" onClick={onOpenCreate}>
            <Plus size={15} /> Новая сборка
          </button>
        </div>
      </div>

      {instances.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 36 }}>
          <p className="muted" style={{ marginBottom: 14 }}>
            Пока нет ни одной сборки. Создайте первую сборку или импортируйте .mrpack от друга.
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenCreate}>
            <Plus size={16} /> Создать первую сборку
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '250px 1fr', gap: 16 }}>
          {/* Instance list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {instances.map((inst) => (
              <button
                key={inst.id}
                type="button"
                className={`instance-compact ${active?.id === inst.id ? 'selected' : ''}`}
                style={{ textAlign: 'left' }}
                onClick={() => onSelectInstance(inst.id)}
              >
                <strong style={{ fontSize: 14 }}>{inst.name}</strong>
                <div className="small muted">
                  {inst.gameVersion} · {loaderLabel(inst.loader)}
                </div>
              </button>
            ))}
          </div>

          {/* Selected instance workspace */}
          {active && (
            <div className="card">
              <div className="row-between" style={{ marginBottom: 14 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{active.name}</h2>
                  <div className="small muted mono">{active.dirPath}</div>
                </div>
                <div className="row">
                  {active.installState === 'ready' ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onPlayInstance(active.id)}
                    >
                      <Play size={15} fill="currentColor" /> Играть
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onInstallInstance(active.id)}
                    >
                      <Download size={15} /> Установить
                    </button>
                  )}
                </div>
              </div>

              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${tab === 'overview' ? 'active' : ''}`}
                  onClick={() => setTab('overview')}
                >
                  <ShieldCheck size={14} /> Обзор и проверка
                </button>
                <button
                  type="button"
                  className={`tab-btn ${tab === 'mods' ? 'active' : ''}`}
                  onClick={() => setTab('mods')}
                >
                  <Package size={14} /> Моды (Modrinth)
                </button>
                <button
                  type="button"
                  className={`tab-btn ${tab === 'worlds' ? 'active' : ''}`}
                  onClick={() => setTab('worlds')}
                >
                  <HardDrive size={14} /> Миры и бэкапы
                </button>
                <button
                  type="button"
                  className={`tab-btn ${tab === 'performance' ? 'active' : ''}`}
                  onClick={() => setTab('performance')}
                >
                  <Sliders size={14} /> Производительность
                </button>
              </div>

              {tab === 'overview' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    <span className="pill accent">Версия: {active.gameVersion}</span>
                    <span className="pill">
                      Загрузчик: {loaderLabel(active.loader)} {active.loaderVersion ?? ''}
                    </span>
                    <span className="pill">
                      Статус: {active.installState === 'ready' ? 'Установлена' : 'Требуется установка'}
                    </span>
                  </div>

                  <div className="row" style={{ flexWrap: 'wrap', marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={verifying}
                      onClick={handleVerify}
                    >
                      <ShieldCheck size={15} />
                      {verifying ? 'Проверка SHA-1…' : 'Проверить и восстановить файлы'}
                    </button>

                    <button type="button" className="btn" onClick={handleExportMrpack}>
                      <Archive size={15} /> Экспортировать .mrpack
                    </button>

                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => onDeleteInstance(active.id)}
                    >
                      <Trash2 size={15} /> Удалить сборку
                    </button>
                  </div>
                  <p className="small muted" style={{ margin: 0 }}>
                    Проверка целостности сверяет клиент, библиотеки и ассеты по SHA-1 из манифеста
                    и сохраняет ваши миры, моды и настройки. Экспорт .mrpack автоматически исключает
                    токены, сессии и личные данные.
                  </p>
                </div>
              )}

              {tab === 'mods' && (
                <div>
                  {active.loader === 'vanilla' ? (
                    <p className="muted">
                      Эта сборка использует чистую ваниль. Чтобы устанавливать моды из Modrinth,
                      создайте сборку с Fabric, Forge или NeoForge.
                    </p>
                  ) : (
                    <>
                      <form onSubmit={handleSearchMods} className="row" style={{ marginBottom: 14 }}>
                        <input
                          className="input"
                          style={{ flex: 1 }}
                          value={modQuery}
                          onChange={(e) => setModQuery(e.target.value)}
                          placeholder={`Поиск модов на Modrinth для ${active.gameVersion} (${loaderLabel(active.loader)})…`}
                        />
                        <button type="submit" className="btn btn-primary" disabled={busyMods}>
                          <Search size={15} /> Найти
                        </button>
                      </form>

                      {pendingPlan && (
                        <div
                          className="card"
                          style={{
                            marginBottom: 14,
                            borderColor: 'rgba(134, 223, 156, 0.45)',
                            background: 'rgba(134, 223, 156, 0.06)',
                          }}
                        >
                          <div className="row-between" style={{ marginBottom: 6 }}>
                            <strong>Подтверждение установки: {pendingPlan.filename}</strong>
                            <span className="pill accent">{pendingPlan.versionNumber}</span>
                          </div>
                          {pendingPlan.requiredDependencies.length > 0 ? (
                            <div className="small" style={{ marginBottom: 10 }}>
                              Обязательные зависимости (установятся автоматически):{' '}
                              {pendingPlan.requiredDependencies.map((d) => d.title).join(', ')}
                            </div>
                          ) : (
                            <div className="small muted" style={{ marginBottom: 10 }}>
                              Обязательных зависимостей не требуется.
                            </div>
                          )}
                          <div className="row">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busyMods}
                              onClick={() => handleInstallMod(pendingPlan.projectId)}
                            >
                              Установить мод
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setPendingPlan(null)}
                            >
                              Отмена
                            </button>
                          </div>
                        </div>
                      )}

                      {modResults.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                          {modResults.map((hit) => (
                            <div key={hit.projectId} className="row-between card" style={{ padding: 11 }}>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <strong>{hit.title}</strong>{' '}
                                <span className="small muted">от {hit.author}</span>
                                <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {hit.description}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={busyMods}
                                onClick={() => handlePreviewModDeps(hit.projectId)}
                              >
                                Установить
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <h3 className="section-title" style={{ marginTop: 10 }}>
                        Установленные моды ({installedMods.length})
                      </h3>
                      {installedMods.length === 0 ? (
                        <p className="small muted">Папка mods пока пуста.</p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {installedMods.map((m) => (
                            <div key={m.filename} className="row-between small" style={{ padding: '6px 10px', background: '#131614', borderRadius: 8 }}>
                              <span className="mono">{m.filename}</span>
                              <span className="muted">{formatBytes(m.sizeBytes)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {tab === 'worlds' && (
                <div>
                  <h3 className="section-title" style={{ marginTop: 0 }}>
                    Миры сборки ({worlds.length})
                  </h3>
                  {worlds.length === 0 ? (
                    <p className="small muted">
                      В этой сборке ещё нет сохранённых миров (папка saves пуста).
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
                      {worlds.map((w) => (
                        <div key={w.name} className="row-between card" style={{ padding: 12 }}>
                          <div>
                            <strong>{w.name}</strong>
                            <div className="small muted">
                              {formatBytes(w.sizeBytes)} · изменён {formatDateTime(w.modifiedAt)}
                            </div>
                          </div>
                          <div className="row">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyWorlds}
                              onClick={() => handleBackupWorld(w.name, 'pre-update')}
                            >
                              Бэкап перед обновлением
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busyWorlds}
                              onClick={() => handleBackupWorld(w.name)}
                            >
                              Создать копию
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <h3 className="section-title">Резервные копии ({backups.length})</h3>
                  {backups.length === 0 ? (
                    <p className="small muted">Резервных копий пока нет.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {backups.map((b) => (
                        <div key={b.filename} className="row-between card" style={{ padding: 11 }}>
                          <div>
                            <strong>{b.worldName}</strong>{' '}
                            <span className="small mono muted">{b.filename}</span>
                            <div className="small muted">
                              {formatDateTime(b.createdAt)} · {formatBytes(b.sizeBytes)}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busyWorlds}
                            onClick={() => handleRestoreBackup(b)}
                          >
                            <RotateCcw size={13} /> Восстановить
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'performance' && (
                <div>
                  <div className="field">
                    <label>
                      Оперативная память: <strong>{ramMb} МБ</strong> (всего в системе:{' '}
                      {memoryInfo.totalMb} МБ, доступно: {memoryInfo.availableMb} МБ)
                    </label>
                    <input
                      type="range"
                      min={1024}
                      max={Math.max(4096, Math.min(16384, memoryInfo.totalMb - 1024))}
                      step={256}
                      value={ramMb}
                      onChange={(e) => setRamMb(Number(e.target.value))}
                    />
                  </div>

                  <div className="row">
                    <div className="field" style={{ flex: 1 }}>
                      <label htmlFor="perf-w">Ширина окна</label>
                      <input
                        id="perf-w"
                        type="number"
                        className="input"
                        value={winW}
                        onChange={(e) => setWinW(Number(e.target.value))}
                      />
                    </div>
                    <div className="field" style={{ flex: 1 }}>
                      <label htmlFor="perf-h">Высота окна</label>
                      <input
                        id="perf-h"
                        type="number"
                        className="input"
                        value={winH}
                        onChange={(e) => setWinH(Number(e.target.value))}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="perf-jvm">Аргументы JVM</label>
                    <input
                      id="perf-jvm"
                      className="input mono"
                      value={jvmArgs}
                      onChange={(e) => setJvmArgs(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="perf-java">
                      Переопределить путь к Java (оставьте пустым для автоподбора)
                    </label>
                    <select
                      id="perf-java"
                      className="select"
                      value={javaPath}
                      onChange={(e) => setJavaPath(e.target.value)}
                    >
                      <option value="">Автоматический подбор нужной Java</option>
                      {javaList.map((j) => (
                        <option key={j.path} value={j.path}>
                          Java {j.majorVersion} ({j.source}) — {j.path}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="row" style={{ marginTop: 14 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleSavePerformance}
                    >
                      Сохранить параметры
                    </button>
                    <button type="button" className="btn" onClick={handleResetPerformance}>
                      <RotateCcw size={14} /> Сбросить к рабочим значениям
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
