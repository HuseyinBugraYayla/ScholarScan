import { Camera, FolderOpen, FileText, ImagePlus, Settings } from 'lucide-react';

export type MainTab = 'documents' | 'courses' | 'settings';

interface BottomTabBarProps {
  activeTab: MainTab;
  isBusy: boolean;
  onSelectTab: (tab: MainTab) => void;
  onStartCapture: () => void;
  onImportFiles: (files: FileList) => void;
}

export function BottomTabBar({
  activeTab,
  isBusy,
  onSelectTab,
  onStartCapture,
  onImportFiles,
}: BottomTabBarProps) {
  return (
    <nav className="bottom-tabbar" aria-label="Ana gezinme">
      <button
        type="button"
        className={`tabbar-item ${activeTab === 'documents' ? 'active' : ''}`}
        onClick={() => onSelectTab('documents')}
      >
        <FileText size={22} strokeWidth={activeTab === 'documents' ? 2.3 : 1.9} />
        <span>Belgeler</span>
      </button>

      <button
        type="button"
        className={`tabbar-item ${activeTab === 'courses' ? 'active' : ''}`}
        onClick={() => onSelectTab('courses')}
      >
        <FolderOpen size={22} strokeWidth={activeTab === 'courses' ? 2.3 : 1.9} />
        <span>Dersler</span>
      </button>

      <div className="tabbar-scan-slot">
        <button
          type="button"
          className="tabbar-scan-fab"
          onClick={onStartCapture}
          disabled={isBusy}
          aria-label="Kamerayla yeni tarama başlat"
        >
          <Camera size={27} strokeWidth={2.2} />
        </button>
        <span className="tabbar-scan-label">Tara</span>
      </div>

      <label
        className={`tabbar-item ${isBusy ? 'disabled' : ''}`}
        style={{ cursor: isBusy ? 'not-allowed' : 'pointer' }}
      >
        <ImagePlus size={22} strokeWidth={1.9} />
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
        className={`tabbar-item ${activeTab === 'settings' ? 'active' : ''}`}
        onClick={() => onSelectTab('settings')}
      >
        <Settings size={22} strokeWidth={activeTab === 'settings' ? 2.3 : 1.9} />
        <span>Ayarlar</span>
      </button>
    </nav>
  );
}
