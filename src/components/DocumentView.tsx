import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  FileDown,
  RefreshCw,
  RotateCw,
  Share2,
  SlidersHorizontal,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { Course, FilterMode, ScanDocument, ScanPage } from '../types/models.ts';
import { BlobImage } from './BlobImage.tsx';

interface DocumentViewProps {
  document: ScanDocument;
  pages: ScanPage[];
  courses: Course[];
  isBusy: boolean;
  showFilterMenu: boolean;
  onCloseFilterMenu: () => void;
  onBack: () => void;
  onUpdateMeta: (patch: Partial<Pick<ScanDocument, 'title' | 'courseId' | 'date'>>) => void;
  onAddCapture: () => void;
  onOpenEditor: (page: ScanPage) => void;
  onRetakePage: (page: ScanPage) => void;
  onRotatePage: (page: ScanPage) => void;
  onMovePage: (pageIndex: number, dir: -1 | 1) => void;
  onDeletePage: (page: ScanPage) => void;
  onApplyFilterToAll: (filter: FilterMode) => void;
  onQuickSharePdf: () => void;
  onOpenExport: () => void;
}

const FILTER_LABELS: Record<FilterMode, string> = {
  original: 'Orijinal',
  color: 'Renkli',
  grayscale: 'Gri',
  bw: 'Siyah-Beyaz',
};

export function DocumentView({
  document: doc,
  pages,
  courses,
  isBusy,
  showFilterMenu,
  onCloseFilterMenu,
  onBack,
  onUpdateMeta,
  onAddCapture,
  onOpenEditor,
  onRetakePage,
  onRotatePage,
  onMovePage,
  onDeletePage,
  onApplyFilterToAll,
  onQuickSharePdf,
  onOpenExport,
}: DocumentViewProps) {

  return (
    <div className="ios-view">
      {/* iOS Top Navigation */}
      <div className="doc-topbar">
        <button type="button" className="ios-back-btn" onClick={onBack}>
          <ChevronLeft size={22} /> Belgeler
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pages.length === 0 || isBusy}
            onClick={onQuickSharePdf}
            title="Tek tıkla Dengeli A4 PDF oluştur ve paylaş"
          >
            <Share2 size={15} color="var(--accent)" /> Paylaş
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={pages.length === 0 || isBusy}
            onClick={onOpenExport}
          >
            <FileDown size={16} /> PDF ({pages.length})
          </button>
        </div>
      </div>

      {/* Document metadata card (auto-saved in IndexedDB) */}
      <div className="doc-header-card">
        <div className="doc-meta-grid">
          <label className="field-label">
            Belge / Dosya Adı
            <input
              className="field-input"
              value={doc.title}
              onChange={(e) => onUpdateMeta({ title: e.target.value })}
              placeholder="Ör. Hafta 04 Türev Uygulamaları"
            />
          </label>
          <label className="field-label">
            Ders Klasörü
            <select
              className="field-select"
              value={doc.courseId}
              onChange={(e) => onUpdateMeta({ courseId: e.target.value })}
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Tarih
            <input
              type="date"
              className="field-input"
              value={doc.date}
              onChange={(e) => onUpdateMeta({ date: e.target.value })}
            />
          </label>
        </div>

        {showFilterMenu && pages.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Wand2 size={13} /> Tüm sayfalara uygula:
            </span>
            {(['bw', 'grayscale', 'color', 'original'] as FilterMode[]).map((f) => (
              <button
                key={f}
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy}
                onClick={() => {
                  onApplyFilterToAll(f);
                  onCloseFilterMenu();
                }}
              >
                {FILTER_LABELS[f]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Pages Grid */}
      {pages.length === 0 ? (
        <div className="empty-state">
          <Camera size={40} color="var(--text-subtle)" />
          <h3>Bu belgede henüz sayfa yok</h3>
          <p>Alttaki <strong>Sayfa Çek</strong> veya <strong>Galeri</strong> düğmesiyle sayfa ekleyin.</p>
          <button type="button" className="btn btn-primary" onClick={onAddCapture}>
            <Camera size={18} /> İlk Sayfayı Tara
          </button>
        </div>
      ) : (
        <div className="page-grid">
          {pages.map((page, index) => (
            <div key={page.id} className="page-card">
              <div className="page-preview-wrap" onClick={() => onOpenEditor(page)} title="Düzenlemek için dokunun">
                <BlobImage blob={page.thumbnailBlob} alt={`Sayfa ${index + 1}`} />
                <span className="page-index-badge">{index + 1}</span>
                {page.blurWarning && (
                  <span className="page-warn-badge" title="Bulanık olabilir — yeniden çekmeyi düşünebilirsiniz">
                    <AlertTriangle size={11} /> Bulanık
                  </span>
                )}
                <span className="page-filter-chip">
                  {FILTER_LABELS[page.filter]}
                  {page.splitHalf !== 'full' ? ` · ${page.splitHalf === 'left' ? 'Sol' : 'Sağ'}` : ''}
                  {page.autoFlattened ? ' · Düz' : ''}
                  {(page.fingersRemovedCount ?? 0) > 0 ? ' · Parmak✓' : ''}
                </span>
              </div>
              <div className="page-controls">
                <button
                  type="button"
                  title="Sola taşı"
                  disabled={index === 0 || isBusy}
                  onClick={() => onMovePage(index, -1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  title="Sağa taşı"
                  disabled={index === pages.length - 1 || isBusy}
                  onClick={() => onMovePage(index, 1)}
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  title="90° döndür"
                  disabled={isBusy}
                  onClick={() => onRotatePage(page)}
                >
                  <RotateCw size={15} />
                </button>
                <button
                  type="button"
                  title="Kırp / İyileştir"
                  disabled={isBusy}
                  onClick={() => onOpenEditor(page)}
                >
                  <SlidersHorizontal size={15} />
                </button>
                <button
                  type="button"
                  className="danger"
                  title="Sayfayı sil"
                  disabled={isBusy}
                  onClick={() => {
                    if (confirm(`${index + 1}. sayfa silinsin mi?`)) {
                      onDeletePage(page);
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ width: '100%', borderRadius: 0, borderTop: '0.5px solid var(--border)', fontSize: '0.73rem' }}
                onClick={() => onRetakePage(page)}
                disabled={isBusy}
              >
                <RefreshCw size={12} /> Yeniden Çek
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
