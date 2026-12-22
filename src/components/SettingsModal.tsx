import { X, ShieldCheck } from 'lucide-react';
import type { AppSettings, FilterMode } from '../types/models.ts';

interface SettingsModalProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

export function SettingsModal({ settings, onUpdate, onClose }: SettingsModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Ayarlar</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="info-banner" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} color="var(--success)" />
              <span>
                <strong>%100 Gizlilik &amp; Çevrimdışı:</strong> Tüm görüntüler yalnızca bu cihazda işlenir. Sunucuya yükleme, reklam, filigran veya sayfa sınırı yoktur.
              </span>
            </div>
          </div>

          <label className="checkbox-row">
            <span>Otomatik belge kenarı algılama</span>
            <input
              type="checkbox"
              checked={settings.autoEdgeDetect}
              onChange={(e) => onUpdate({ autoEdgeDetect: e.target.checked })}
            />
          </label>

          <label className="checkbox-row">
            <span>Net ve sabitken otomatik çekim</span>
            <input
              type="checkbox"
              checked={settings.autoCapture}
              onChange={(e) => onUpdate({ autoCapture: e.target.checked })}
            />
          </label>

          <label className="checkbox-row">
            <span>Açık defter çift sayfasını otomatik ayır</span>
            <input
              type="checkbox"
              checked={settings.autoSplitSpread}
              onChange={(e) => onUpdate({ autoSplitSpread: e.target.checked })}
            />
          </label>

          <label className="field-label">
            Varsayılan tarama filtresi
            <select
              className="field-select"
              value={settings.defaultFilter}
              onChange={(e) => onUpdate({ defaultFilter: e.target.value as FilterMode })}
            >
              <option value="bw">Akademik Siyah-Beyaz (Kurşun Kalem Korumalı)</option>
              <option value="grayscale">Gri Tonlamalı (Gölge Azaltılmış)</option>
              <option value="color">Renkli (Kalemler ve Grafikler)</option>
              <option value="original">Orijinal (Ham Görüntü)</option>
            </select>
          </label>

          <div className="field-label">
            Tema
            <div className="option-grid">
              <button
                className={`option-card ${settings.theme === 'light' ? 'active' : ''}`}
                onClick={() => onUpdate({ theme: 'light' })}
              >
                <strong>Açık Tema</strong>
                <span>Akademik kâğıt görünümü</span>
              </button>
              <button
                className={`option-card ${settings.theme === 'dark' ? 'active' : ''}`}
                onClick={() => onUpdate({ theme: 'dark' })}
              >
                <strong>Koyu Tema</strong>
                <span>Gece çalışma modu</span>
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>
            Tamam
          </button>
        </div>
      </div>
    </div>
  );
}
