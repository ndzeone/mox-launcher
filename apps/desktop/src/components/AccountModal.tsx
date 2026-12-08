import React, { useState } from 'react';
import { Globe, UserCheck, X } from 'lucide-react';
import { desktop } from '../lib/tauri';

interface AccountModalProps {
  onAddOffline: (label: string, nickname: string) => Promise<void>;
  onAddMicrosoft: (payload: {
    label: string;
    minecraftUsername: string;
    minecraftUuid: string;
    externalSubject: string;
    ownsJavaEdition: boolean;
    tempStorageKey: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  onAddOffline,
  onAddMicrosoft,
  onClose,
}) => {
  const [provider, setProvider] = useState<'offline' | 'microsoft'>('microsoft');
  const [label, setLabel] = useState('');
  const [nickname, setNickname] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (provider === 'offline') {
        await onAddOffline(label.trim() || nickname.trim(), nickname.trim());
        onClose();
      } else {
        const tempKey = `pending-${Date.now()}`;
        const res = await desktop.loginMicrosoftAccount(tempKey);
        await onAddMicrosoft({
          label: label.trim() || res.minecraftUsername,
          minecraftUsername: res.minecraftUsername,
          minecraftUuid: res.minecraftUuid,
          externalSubject: res.externalSubject,
          ownsJavaEdition: res.ownsJavaEdition,
          tempStorageKey: tempKey,
        });
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Добавить игровой аккаунт">
      <div className="modal">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Добавить игровой аккаунт</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${provider === 'microsoft' ? 'active' : ''}`}
            onClick={() => setProvider('microsoft')}
          >
            <span className="row" style={{ gap: 6 }}>
              <Globe size={14} /> Microsoft / Java
            </span>
          </button>
          <button
            type="button"
            className={`tab-btn ${provider === 'offline' ? 'active' : ''}`}
            onClick={() => setProvider('offline')}
          >
            <span className="row" style={{ gap: 6 }}>
              <UserCheck size={14} /> Локальный (офлайн)
            </span>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="acc-label">Понятное название</label>
            <input
              id="acc-label"
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={
                provider === 'microsoft' ? 'Основной лицензионный' : 'Локальный для тестов'
              }
            />
          </div>

          {provider === 'offline' ? (
            <>
              <div className="field">
                <label htmlFor="acc-nick">Игровой ник (3–16 символов: латиница, цифры, _)</label>
                <input
                  id="acc-nick"
                  className="input"
                  required
                  pattern="[a-zA-Z0-9_]{3,16}"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="PlayerName"
                />
              </div>
              <p className="muted small" style={{ marginTop: 0 }}>
                Подходит для одиночной игры и серверов, которые сами разрешают локальные
                подключения. Устойчивый UUID сохраняется между запусками и устройствами.
              </p>
            </>
          ) : (
            <p className="muted small" style={{ marginTop: 0 }}>
              Откроется официальная страница входа Microsoft в системном браузере. Мох проверит
              владение Minecraft Java Edition и сохранит токены только в системном хранилище
              секретов этого устройства.
            </p>
          )}

          {error && (
            <p style={{ color: 'var(--danger)', fontSize: 13, margin: '10px 0' }}>{error}</p>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="btn" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading
                ? provider === 'microsoft'
                  ? 'Ожидание входа в браузере…'
                  : 'Добавление…'
                : provider === 'microsoft'
                ? 'Войти через Microsoft'
                : 'Добавить профиль'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
