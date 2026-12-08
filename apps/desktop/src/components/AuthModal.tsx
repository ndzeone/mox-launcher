import React, { useState } from 'react';
import { X } from 'lucide-react';

interface AuthModalProps {
  apiUrl: string;
  onChangeApiUrl: (url: string) => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (
    email: string,
    password: string,
    username: string,
    displayName: string
  ) => Promise<void>;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  apiUrl,
  onChangeApiUrl,
  onLogin,
  onRegister,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [serverUrl, setServerUrl] = useState(apiUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (serverUrl.trim() && serverUrl.trim() !== apiUrl) {
        onChangeApiUrl(serverUrl.trim());
      }
      if (mode === 'login') {
        await onLogin(email, password);
      } else {
        await onRegister(email, password, username, displayName || username);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="NDZE ID">
      <div className="modal">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>
            {mode === 'login' ? 'Вход в NDZE ID' : 'Регистрация NDZE ID'}
          </h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => setMode('login')}
          >
            Вход
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
            onClick={() => setMode('register')}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="ndze-api-url">Сервер NDZE ID</label>
            <input
              id="ndze-api-url"
              className="input"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="http://localhost:4000"
            />
          </div>

          <div className="field">
            <label htmlFor="ndze-email">Электронная почта</label>
            <input
              id="ndze-email"
              type="email"
              required
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          {mode === 'register' && (
            <>
              <div className="field">
                <label htmlFor="ndze-username">Уникальный username (для /u/username)</label>
                <input
                  id="ndze-username"
                  required
                  className="input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ndze_player"
                />
              </div>
              <div className="field">
                <label htmlFor="ndze-displayname">Отображаемое имя</label>
                <input
                  id="ndze-displayname"
                  className="input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="NDZE"
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="ndze-password">Пароль</label>
            <input
              id="ndze-password"
              type="password"
              required
              minLength={8}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Минимум 8 символов"
            />
          </div>

          {error && (
            <p style={{ color: 'var(--danger)', fontSize: 13, margin: '8px 0' }}>{error}</p>
          )}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="btn" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading
                ? 'Выполняется…'
                : mode === 'login'
                ? 'Войти'
                : 'Создать NDZE ID'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
