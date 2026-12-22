import { Camera, FileDown, ImagePlus, Wand2 } from 'lucide-react';

interface DocumentBottomBarProps {
  pageCount: number;
  isBusy: boolean;
  showFilterMenu: boolean;
  onAddCapture: () => void;
  onImportFiles: (files: FileList) => void;
  onToggleFilterMenu: () => void;
  onOpenExport: () => void;
}

export function DocumentBottomBar({
  pageCount,
  isBusy,
  showFilterMenu,
  onAddCapture,
  onImportFiles,
  onToggleFilterMenu,
  onOpenExport,
}: DocumentBottomBarProps) {
  return (
    <nav className="doc-bottom-bar" aria-label="Belge işlemleri">
      <button type="button" className="doc-bottom-btn" onClick={onAddCapture} disabled={isBusy}>
        <Camera size={21} />
        <span>Sayfa Çek</span>
      </button>

      <label
        className="doc-bottom-btn"
        style={{ cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.35 : 1 }}
      >
        <ImagePlus size={21} />
        <span>Galeri</span>
        <input
          type="file"
          accept="image/*"
          multiple
          hidden
          disabled={isBusy}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
      </label>

      <button
        type="button"
        className={`doc-bottom-btn ${showFilterMenu ? 'primary' : ''}`}
        disabled={pageCount === 0 || isBusy}
        onClick={onToggleFilterMenu}
      >
        <Wand2 size={21} />
        <span>Filtre (Tümü)</span>
      </button>

      <button
        type="button"
        className="doc-bottom-btn primary"
        disabled={pageCount === 0 || isBusy}
        onClick={onOpenExport}
      >
        <FileDown size={21} />
        <span>PDF / Paylaş</span>
      </button>
    </nav>
  );
}
