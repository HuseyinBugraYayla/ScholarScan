import { useState } from 'react';
import { FileDown, Image as ImageIcon, Share2, X, CheckCircle2 } from 'lucide-react';
import type {
  ExportProgress,
  ImageExportFormat,
  PdfExportOptions,
  PdfPageSize,
  PdfQuality,
} from '../types/models.ts';
import { formatBytes } from '../lib/format.ts';
import { canUseNativeFileShare } from '../export/share.ts';

interface ExportModalProps {
  defaultFileName: string;
  pageCount: number;
  ocrReadyCount: number;
  onExportPdf: (opts: PdfExportOptions, onProgress: (p: ExportProgress) => void) => Promise<{ blob: Blob; fileName: string }>;
  onExportImages: (format: ImageExportFormat, onProgress: (p: ExportProgress) => void) => Promise<{ blob: Blob; fileName: string }>;
  onDeliver: (blob: Blob, fileName: string, preferShare: boolean) => Promise<void>;
  onClose: () => void;
}

export function ExportModal({
  defaultFileName,
  pageCount,
  ocrReadyCount,
  onExportPdf,
  onExportImages,
  onDeliver,
  onClose,
}: ExportModalProps) {
  const [pageSize, setPageSize] = useState<PdfPageSize>('a4');
  const [quality, setQuality] = useState<PdfQuality>('balanced');
  const [addMargin, setAddMargin] = useState(true);
  const [includeOcrLayer, setIncludeOcrLayer] = useState(ocrReadyCount > 0);
  const [fileName, setFileName] = useState(defaultFileName);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<{ blob: Blob; fileName: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shareSupported = canUseNativeFileShare('application/pdf');

  const handleRunPdf = async () => {
    setError(null);
    setResult(null);
    try {
      const cleanName = fileName.trim().endsWith('.pdf') ? fileName.trim() : `${fileName.trim() || 'ScholarScan'}.pdf`;
      const res = await onExportPdf(
        {
          pageSize,
          quality,
          includeOcrLayer,
          addMargin,
          fileName: cleanName,
        },
        (p) => setProgress(p),
      );
      setResult(res);
      setProgress(null);
    } catch (err) {
      setProgress(null);
      setError(`PDF oluşturulamadı: ${err instanceof Error ? err.message : 'Bilinmeyen hata'}`);
    }
  };

  const handleRunImages = async (format: ImageExportFormat) => {
    setError(null);
    setResult(null);
    try {
      const res = await onExportImages(format, (p) => setProgress(p));
      setResult(res);
      setProgress(null);
    } catch (err) {
      setProgress(null);
      setError(`Görsel dışa aktarılamadı: ${err instanceof Error ? err.message : 'Bilinmeyen hata'}`);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Dışa Aktar ({pageCount} sayfa)</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="info-banner warning">{error}</div>}

          <label className="field-label">
            Dosya Adı
            <input
              className="field-input"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
            />
          </label>

          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>PDF Sayfa Boyutu</div>
            <div className="option-grid">
              <button
                className={`option-card ${pageSize === 'a4' ? 'active' : ''}`}
                onClick={() => setPageSize('a4')}
              >
                <strong>A4 (Otomatik Yön)</strong>
                <span>Baskı ve NotebookLM / Claude için ideal</span>
              </button>
              <button
                className={`option-card ${pageSize === 'original' ? 'active' : ''}`}
                onClick={() => setPageSize('original')}
              >
                <strong>Orijinal En-Boy</strong>
                <span>Sayfa oranlarını hiç değiştirmez</span>
              </button>
            </div>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>Kalite ve Dosya Boyutu</div>
            <div className="option-grid-3">
              <button
                className={`option-card ${quality === 'high' ? 'active' : ''}`}
                onClick={() => setQuality('high')}
              >
                <strong>Yüksek</strong>
                <span>İnce formüller, maks 2400px</span>
              </button>
              <button
                className={`option-card ${quality === 'balanced' ? 'active' : ''}`}
                onClick={() => setQuality('balanced')}
              >
                <strong>Dengeli</strong>
                <span>Önerilen, maks 1800px</span>
              </button>
              <button
                className={`option-card ${quality === 'compact' ? 'active' : ''}`}
                onClick={() => setQuality('compact')}
              >
                <strong>Kompakt</strong>
                <span>Küçük boyut, maks 1400px</span>
              </button>
            </div>
          </div>

          {pageSize === 'a4' && (
            <label className="checkbox-row">
              <span>A4 kenar boşluğu ekle</span>
              <input
                type="checkbox"
                checked={addMargin}
                onChange={(e) => setAddMargin(e.target.checked)}
              />
            </label>
          )}

          <label className="checkbox-row">
            <span>
              Aranabilir OCR metin katmanı ({ocrReadyCount}/{pageCount} sayfa hazır)
            </span>
            <input
              type="checkbox"
              checked={includeOcrLayer}
              disabled={ocrReadyCount === 0}
              onChange={(e) => setIncludeOcrLayer(e.target.checked)}
            />
          </label>

          {progress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>{progress.message}</div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {result && (
            <div
              className="info-banner"
              style={{ background: 'var(--success-soft)', color: 'var(--success)', marginBottom: 0 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={18} />
                <span>
                  Hazır: <strong>{result.fileName}</strong> ({formatBytes(result.blob.size)})
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {shareSupported && (
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => void onDeliver(result.blob, result.fileName, true)}
                  >
                    <Share2 size={14} /> Paylaş / Dosyalar
                  </button>
                )}
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => void onDeliver(result.blob, result.fileName, false)}
                >
                  <FileDown size={14} /> İndir
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn btn-secondary btn-sm"
              disabled={Boolean(progress)}
              onClick={() => void handleRunImages('jpeg')}
            >
              <ImageIcon size={14} /> JPG {pageCount > 1 ? '(ZIP)' : ''}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              disabled={Boolean(progress)}
              onClick={() => void handleRunImages('png')}
            >
              <ImageIcon size={14} /> PNG {pageCount > 1 ? '(ZIP)' : ''}
            </button>
          </div>
          <button
            className="btn btn-primary"
            disabled={Boolean(progress)}
            onClick={() => void handleRunPdf()}
          >
            <FileDown size={17} /> {progress ? 'Oluşturuluyor...' : 'PDF Oluştur'}
          </button>
        </div>
      </div>
    </div>
  );
}
