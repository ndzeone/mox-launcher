import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, X } from 'lucide-react';
import type { LaunchResult } from '../types';

interface CrashReportModalProps {
  report: LaunchResult;
  onClose: () => void;
}

export const CrashReportModal: React.FC<CrashReportModalProps> = ({
  report,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!report.sanitizedReport) return;
    await navigator.clipboard.writeText(report.sanitizedReport);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Отчёт о сбое">
      <div className="modal modal-lg">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div className="row" style={{ gap: 8 }}>
            <AlertTriangle size={18} color="var(--danger)" />
            <h3 style={{ margin: 0 }}>Игра завершилась с ошибкой</h3>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
          <span className="pill warn">Код выхода: {report.exitCode}</span>
          <span className="pill mono" style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Журнал: {report.logPath}
          </span>
        </div>

        {report.probableCause && (
          <div
            className="card"
            style={{
              marginBottom: 12,
              borderColor: 'rgba(229, 115, 115, 0.35)',
              background: 'rgba(229, 115, 115, 0.08)',
            }}
          >
            <div className="small muted" style={{ marginBottom: 4 }}>
              Вероятная причина
            </div>
            <div>{report.probableCause}</div>
          </div>
        )}

        <pre
          className="card mono small"
          style={{
            maxHeight: 220,
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            margin: 0,
            background: '#111412',
          }}
        >
          {report.sanitizedReport ?? 'Журнал пуст.'}
        </pre>

        <p className="muted small" style={{ marginTop: 8 }}>
          При копировании из отчёта автоматически удаляются токены, почта и личные пути.
        </p>

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="btn" onClick={onClose}>
            Закрыть
          </button>
          <button type="button" className="btn btn-primary" onClick={handleCopy}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Скопировано' : 'Скопировать отчёт'}
          </button>
        </div>
      </div>
    </div>
  );
};
