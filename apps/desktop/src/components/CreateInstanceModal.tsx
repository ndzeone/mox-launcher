import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { desktop } from '../lib/tauri';
import type {
  GameAccount,
  LoaderType,
  LoaderVersionEntry,
  MinecraftVersionEntry,
} from '../types';

interface CreateInstanceModalProps {
  accounts: GameAccount[];
  recommendedRamMb: number;
  onCreate: (input: {
    name: string;
    gameVersion: string;
    loader: LoaderType;
    loaderVersion: string | null;
    selectedAccountId: string | null;
    ramMb: number;
  }) => Promise<void>;
  onClose: () => void;
}

const PRESET_NAMES = ['Выживание с другом', 'Чистая ваниль', 'Модовая сборка'];

export const CreateInstanceModal: React.FC<CreateInstanceModalProps> = ({
  accounts,
  recommendedRamMb,
  onCreate,
  onClose,
}) => {
  const [name, setName] = useState('Выживание с другом');
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [versions, setVersions] = useState<MinecraftVersionEntry[]>([]);
  const [gameVersion, setGameVersion] = useState('1.21.4');
  const [loader, setLoader] = useState<LoaderType>('vanilla');
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionEntry[]>([]);
  const [loaderVersion, setLoaderVersion] = useState<string>('');
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    accounts[0]?.id ?? ''
  );
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoadingVersions(true);
    desktop
      .fetchMinecraftVersions(includeSnapshots)
      .then((list) => {
        setVersions(list);
        if (list.length > 0 && !list.some((v) => v.id === gameVersion)) {
          setGameVersion(list[0].id);
        }
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoadingVersions(false));
  }, [includeSnapshots]);

  useEffect(() => {
    if (loader === 'vanilla') {
      setLoaderVersions([]);
      setLoaderVersion('');
      return;
    }
    desktop
      .fetchLoaderVersions(loader, gameVersion)
      .then((list) => {
        setLoaderVersions(list);
        setLoaderVersion(list[0]?.version ?? '');
      })
      .catch(() => {
        setLoaderVersions([]);
        setLoaderVersion('');
      });
  }, [loader, gameVersion]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        gameVersion,
        loader,
        loaderVersion: loader === 'vanilla' ? null : loaderVersion || null,
        selectedAccountId: selectedAccountId || null,
        ramMb: recommendedRamMb,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Новая сборка">
      <div className="modal">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Создать сборку</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="inst-name">Название сборки</label>
            <input
              id="inst-name"
              className="input"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="row" style={{ flexWrap: 'wrap', marginTop: 4 }}>
              {PRESET_NAMES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setName(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="row-between" style={{ marginBottom: 8 }}>
            <label htmlFor="inst-version" className="muted small">
              Версия Minecraft {loadingVersions ? '(загрузка…)' : ''}
            </label>
            <label className="row small muted" style={{ cursor: 'pointer', gap: 6 }}>
              <input
                type="checkbox"
                checked={includeSnapshots}
                onChange={(e) => setIncludeSnapshots(e.target.checked)}
              />
              Показывать снапшоты
            </label>
          </div>

          <div className="field">
            <select
              id="inst-version"
              className="select"
              value={gameVersion}
              onChange={(e) => setGameVersion(e.target.value)}
            >
              {versions.length === 0 ? (
                <option value={gameVersion}>{gameVersion}</option>
              ) : (
                versions.slice(0, 80).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} {v.type === 'snapshot' ? '(снапшот)' : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="field">
            <label>Загрузчик</label>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {(['vanilla', 'fabric', 'forge', 'neoforge'] as LoaderType[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  className={`tab-btn ${loader === l ? 'active' : ''}`}
                  onClick={() => setLoader(l)}
                >
                  {l === 'vanilla'
                    ? 'Ваниль'
                    : l === 'fabric'
                    ? 'Fabric'
                    : l === 'forge'
                    ? 'Forge'
                    : 'NeoForge'}
                </button>
              ))}
            </div>
          </div>

          {loader !== 'vanilla' && (
            <div className="field">
              <label htmlFor="inst-loader-ver">Версия {loader}</label>
              <select
                id="inst-loader-ver"
                className="select"
                value={loaderVersion}
                onChange={(e) => setLoaderVersion(e.target.value)}
              >
                {loaderVersions.length === 0 ? (
                  <option value="">Нет совместимых версий для {gameVersion}</option>
                ) : (
                  loaderVersions.map((lv) => (
                    <option key={lv.version} value={lv.version}>
                      {lv.version} {lv.stable ? '' : '(beta)'}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {accounts.length > 0 && (
            <div className="field">
              <label htmlFor="inst-account">Игровой аккаунт по умолчанию</label>
              <select
                id="inst-account"
                className="select"
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.label} — {acc.minecraftUsername} (
                    {acc.provider === 'microsoft' ? 'Microsoft' : 'Локальный'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {error && (
            <p style={{ color: 'var(--danger)', fontSize: 13, margin: '8px 0' }}>{error}</p>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="btn" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Создание…' : 'Создать сборку'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
