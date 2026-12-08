import React, { useState } from 'react';
import { FileArchive, X } from 'lucide-react';
import { formatBytes, loaderLabel } from '../lib/format';
import { desktop } from '../lib/tauri';
import type { Instance, MrpackPreview } from '../types';

interface ImportMrpackModalProps {
  onImported: (instance: Instance) => void;
  onClose: () => void;
}

export const ImportMrpackModal: React.FC<ImportMrpackModalProps> = ({
  onImported,
  onClose,
}) => {
  const [filePath, setFilePath] = useState<string | null>(null);
  const [preview, setPreview] = useState<MrpackPreview | null>(null);
  const [customName, setCustomName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickFile = async () => {
    setError(null);
    try {
      const selected = await desktop.pickFile('Выберите файл .mrpack', ['mrpack']);
      if (!selected) return;
      setFilePath(selected);
      const info = await desktop.previewMrpackFile(selected);
      setPreview(info);
      setCustomName(info.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImport = async () => {
    if (!filePath) return;
    setLoading(true);
    setError(null);
    try {
      const inst = await desktop.importMrpackFile(filePath, customName.trim() || undefined);
      onImported(inst);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Импорт .mrpack">
      <div className="modal modal-lg">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Импорт сборки (.mrpack)</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>

        <button type="button" className="btn" onClick={pickFile}>
          <FileArchive size={16} /> Выбрать .mrpack файл
        </button>

        {preview && (
          <div style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="mrpack-name">Название новой сборки</label>
              <input
                id="mrpack-name"
                className="input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </div>

            <div className="row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
              <span className="pill accent">Minecraft {preview.gameVersion}</span>
              <span className="pill">
                {loaderLabel(preview.loader)} {preview.loaderVersion ?? ''}
              </span>
              <span className="pill">Файлов Modrinth: {preview.filesCount}</span>
              <span className="pill">Overrides: {preview.overridesCount}</span>
              <span className="pill">Загрузка: {formatBytes(preview.totalDownloadBytes)}</span>
            </div>

            {preview.summary && (
              <p className="muted small" style={{ margin: '6px 0 10px' }}>
                {preview.summary}
              </p>
            )}

            <div className="card" style={{ maxHeight: 190, overflowY: 'auto', padding: 10 }}>
              <div className="small muted" style={{ marginBottom: 6 }}>
                Состав архива перед импортом:
              </div>
              {preview.filePaths.length === 0 ? (
                <div className="small muted">Только overrides-файлы ({preview.overridesCount})</div>
              ) : (
                preview.filePaths.map((p) => (
                  <div key={p} className="small mono" style={{ padding: '2px 0' }}>
                    {p}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {error && (
          <p style={{ color: 'var(--danger)', fontSize: 13, margin: '10px 0' }}>{error}</p>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="btn" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!preview || loading}
            onClick={handleImport}
          >
            {loading ? 'Импорт и загрузка файлов…' : 'Импортировать сборку'}
          </button>
        </div>
      </div>
    </div>
  );
};
