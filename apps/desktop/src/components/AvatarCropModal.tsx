import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface AvatarCropModalProps {
  onClose: () => void;
  onSave: (blob: Blob) => Promise<void>;
}

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  onClose,
  onSave,
}) => {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Выберите изображение PNG, JPEG или WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Размер файла не должен превышать 2 МБ.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImageSrc(String(reader.result));
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!imageSrc || !previewCanvasRef.current) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      drawCrop();
    };
    img.src = imageSrc;
  }, [imageSrc]);

  const drawCrop = () => {
    const canvas = previewCanvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#101210';
    ctx.fillRect(0, 0, size, size);

    const minSide = Math.min(img.width, img.height);
    const cropSize = minSide / zoom;
    const sx = Math.max(
      0,
      Math.min(img.width - cropSize, (img.width - cropSize) / 2 + offsetX)
    );
    const sy = Math.max(
      0,
      Math.min(img.height - cropSize, (img.height - cropSize) / 2 + offsetY)
    );
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, size, size);
  };

  useEffect(() => {
    drawCrop();
  }, [zoom, offsetX, offsetY]);

  const handleConfirm = async () => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !imageSrc) return;
    setSaving(true);
    setError(null);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) throw new Error('Не удалось сформировать PNG.');
      await onSave(blob);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Загрузка аватара">
      <div className="modal">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Обрезка аватара</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>

        <div className="field">
          <label htmlFor="avatar-file-input">Файл изображения (PNG, JPEG, WebP до 2 МБ)</label>
          <input
            id="avatar-file-input"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="input"
          />
        </div>

        {imageSrc && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, margin: '14px 0' }}>
            <canvas
              ref={previewCanvasRef}
              width={256}
              height={256}
              style={{
                width: 176,
                height: 176,
                borderRadius: '50%',
                border: '2px solid var(--accent)',
                background: '#101210',
              }}
            />

            <div style={{ width: '100%' }}>
              <div className="field">
                <label>Масштаб: {zoom.toFixed(2)}x</label>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                />
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Сдвиг X</label>
                  <input
                    type="range"
                    min={-200}
                    max={200}
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                  />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Сдвиг Y</label>
                  <input
                    type="range"
                    min={-200}
                    max={200}
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {error && (
          <p style={{ color: 'var(--danger)', fontSize: 13, margin: '8px 0' }}>{error}</p>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="btn" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!imageSrc || saving}
            onClick={handleConfirm}
          >
            {saving ? 'Загрузка…' : 'Сохранить аватар'}
          </button>
        </div>
      </div>
    </div>
  );
};
