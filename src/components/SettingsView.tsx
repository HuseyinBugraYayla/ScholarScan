import {
  BookOpen,
  Crop,
  Hand,
  HardDrive,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Waves,
} from 'lucide-react';
import type { AppSettings, FilterMode } from '../types/models.ts';
import { formatBytes } from '../lib/format.ts';

interface SettingsViewProps {
  settings: AppSettings;
  storageInfo: { usage: number; quota: number; persisted: boolean };
  documentCount: number;
  onUpdate: (patch: Partial<AppSettings>) => void;
}

export function SettingsView({
  settings,
  storageInfo,
  documentCount,
  onUpdate,
}: SettingsViewProps) {
  return (
    <div className="ios-view">
      <div className="ios-large-header">
        <div>
          <h1>Ayarlar</h1>
          <p className="ios-subtitle">Tarama tercihleri, tema ve gizlilik durumu</p>
        </div>
      </div>

      {/* Appearance */}
      <div className="ios-section-title">Görünüm</div>
      <div className="ios-group">
        <div className="ios-row" style={{ gap: 10 }}>
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
              {settings.theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
            </span>
            <div>
              <strong>Tema</strong>
              <small>Açık akademik kâğıt veya gece modu</small>
            </div>
          </div>
          <div className="ios-segmented">
            <button
              type="button"
              className={settings.theme === 'light' ? 'active' : ''}
              onClick={() => onUpdate({ theme: 'light' })}
            >
              Açık
            </button>
            <button
              type="button"
              className={settings.theme === 'dark' ? 'active' : ''}
              onClick={() => onUpdate({ theme: 'dark' })}
            >
              Koyu
            </button>
          </div>
        </div>
      </div>

      {/* Scan & Image Processing */}
      <div className="ios-section-title">Tarama ve Görüntü İşleme</div>
      <div className="ios-group">
        <label className="ios-row">
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Crop size={17} />
            </span>
            <div>
              <strong>Otomatik kenar algılama</strong>
              <small>Çekimde sayfanın 4 köşesini bulur</small>
            </div>
          </div>
          <span className="ios-switch">
            <input
              type="checkbox"
              checked={settings.autoEdgeDetect}
              onChange={(e) => onUpdate({ autoEdgeDetect: e.target.checked })}
            />
            <span className="ios-switch-slider" />
          </span>
        </label>

        <label className="ios-row">
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
              <Sparkles size={17} />
            </span>
            <div>
              <strong>Net ve sabitken otomatik çekim</strong>
              <small>Kamerayı sabit tutunca kendi çeker</small>
            </div>
          </div>
          <span className="ios-switch">
            <input
              type="checkbox"
              checked={settings.autoCapture}
              onChange={(e) => onUpdate({ autoCapture: e.target.checked })}
            />
            <span className="ios-switch-slider" />
          </span>
        </label>

        <label className="ios-row">
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
              <BookOpen size={17} />
            </span>
            <div>
              <strong>Çift sayfayı otomatik ayır</strong>
              <small>Açık defteri sol ve sağ 2 sayfaya böler</small>
            </div>
          </div>
          <span className="ios-switch">
            <input
              type="checkbox"
              checked={settings.autoSplitSpread}
              onChange={(e) => onUpdate({ autoSplitSpread: e.target.checked })}
            />
            <span className="ios-switch-slider" />
          </span>
        </label>

        <div className="ios-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <strong style={{ fontSize: '0.88rem' }}>Varsayılan tarama filtresi</strong>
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
        </div>
      </div>

      {/* vFlat Smart Corrections */}
      <div className="ios-section-title">vFlat Akıllı Düzeltmeler</div>
      <div className="ios-group">
        <label className="ios-row">
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Waves size={17} />
            </span>
            <div>
              <strong>Eğri sayfaları otomatik düzleştir</strong>
              <small>Açık kitap/defter kıvrımını ve sırt gölgesini açar</small>
            </div>
          </div>
          <span className="ios-switch">
            <input
              type="checkbox"
              checked={settings.autoFlatten}
              onChange={(e) => onUpdate({ autoFlatten: e.target.checked })}
            />
            <span className="ios-switch-slider" />
          </span>
        </label>

        <label className="ios-row">
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
              <Hand size={17} />
            </span>
            <div>
              <strong>Görünür parmakları temizle</strong>
              <small>Kenara basan parmakları kâğıt dokusuyla kapatır</small>
            </div>
          </div>
          <span className="ios-switch">
            <input
              type="checkbox"
              checked={settings.autoFingerRemoval}
              onChange={(e) => onUpdate({ autoFingerRemoval: e.target.checked })}
            />
            <span className="ios-switch-slider" />
          </span>
        </label>
      </div>

      {/* Storage & Privacy */}
      <div className="ios-section-title">Depolama ve Gizlilik</div>
      <div className="ios-group">
        <div className="ios-row">
          <div className="ios-row-label">
            <span className="ios-row-icon" style={{ background: 'var(--surface-alt)', color: 'var(--text-muted)' }}>
              <HardDrive size={17} />
            </span>
            <div>
              <strong>Yerel belge alanı</strong>
              <small>{documentCount} belge cihazda saklanıyor</small>
            </div>
          </div>
          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
            {formatBytes(storageInfo.usage)}
            {storageInfo.persisted ? ' · Kalıcı' : ''}
          </span>
        </div>

        <div className="ios-row" style={{ alignItems: 'flex-start' }}>
          <div className="ios-row-label" style={{ alignItems: 'flex-start' }}>
            <span className="ios-row-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)' }}>
              <ShieldCheck size={17} />
            </span>
            <div>
              <strong>%100 Cihaz-İçi &amp; Ücretsiz</strong>
              <small style={{ lineHeight: 1.45 }}>
                Tüm görüntüler, kırpma, iyileştirme, OCR ve PDF üretimi yalnızca bu cihazda yapılır. Reklam, filigran, abonelik, hesap veya sunucuya yükleme yoktur.
              </small>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
