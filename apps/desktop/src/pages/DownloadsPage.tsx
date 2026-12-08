import React from 'react';
import { RefreshCw, Square } from 'lucide-react';
import { formatBytes, formatDateTime, formatSpeed } from '../lib/format';
import type { DownloadTask } from '../types';

interface DownloadsPageProps {
  tasks: DownloadTask[];
  onCancel: (taskId: string) => void;
  onRetryInstance: (instanceId: string) => void;
}

export const DownloadsPage: React.FC<DownloadsPageProps> = ({
  tasks,
  onCancel,
  onRetryInstance,
}) => {
  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Центр загрузок</h1>
          <p className="page-subtitle">
            Очередь установки, скорость, отмена и повтор с повторным использованием проверенных файлов
          </p>
        </div>
      </div>

      {tasks.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <p className="muted" style={{ margin: 0 }}>
            Загрузок пока нет. Установите сборку с главного экрана, чтобы увидеть прогресс здесь.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tasks.map((t) => {
            const pct =
              t.totalBytes > 0
                ? Math.min(100, Math.round((t.downloadedBytes / t.totalBytes) * 100))
                : t.status === 'completed'
                ? 100
                : 0;
            const remaining = Math.max(0, t.totalBytes - t.downloadedBytes);

            return (
              <div key={t.id} className="card">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <div>
                    <strong>{t.title}</strong>
                    <div className="small muted">{t.stage}</div>
                  </div>
                  <div className="row">
                    <span
                      className={`pill ${
                        t.status === 'completed' || t.status === 'running'
                          ? 'accent'
                          : t.status === 'failed'
                          ? 'warn'
                          : ''
                      }`}
                    >
                      {t.status === 'running'
                        ? 'Загрузка'
                        : t.status === 'completed'
                        ? 'Готово'
                        : t.status === 'cancelled'
                        ? 'Отменено'
                        : t.status === 'failed'
                        ? 'Ошибка'
                        : 'В очереди'}
                    </span>

                    {t.status === 'running' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => onCancel(t.id)}
                      >
                        <Square size={12} /> Отменить
                      </button>
                    )}

                    {(t.status === 'failed' || t.status === 'cancelled') &&
                      t.instanceId && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => onRetryInstance(t.instanceId!)}
                        >
                          <RefreshCw size={12} /> Повторить
                        </button>
                      )}
                  </div>
                </div>

                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>

                <div className="row-between small muted">
                  <span>
                    {formatBytes(t.downloadedBytes)} / {formatBytes(t.totalBytes)} ({pct}%)
                    {t.status === 'running' && remaining > 0
                      ? ` · осталось ${formatBytes(remaining)}`
                      : ''}
                  </span>
                  <span>
                    {t.status === 'running'
                      ? formatSpeed(t.speedBps)
                      : formatDateTime(t.updatedAt)}
                  </span>
                </div>

                {t.error && (
                  <div className="small" style={{ color: 'var(--danger)', marginTop: 6 }}>
                    {t.error}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
