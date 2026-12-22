import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  ImagePlus,
  Sparkles,
  X,
} from 'lucide-react';
import type { FilterMode, ScanPage } from '../types/models.ts';
import { AutoCaptureTracker, type AutoCaptureStatus } from '../cv/cameraAssist.ts';
import { captureVideoPhotoBlob, grabVideoFrame } from '../cv/imageIO.ts';
import { toGrayscale } from '../cv/types.ts';
import { BlobImage } from './BlobImage.tsx';

interface CaptureViewProps {
  existingPages: ScanPage[];
  autoCaptureEnabled: boolean;
  autoSplitEnabled: boolean;
  defaultFilter: FilterMode;
  isBusy: boolean;
  singleRetakeMode?: boolean;
  onToggleAutoCapture: () => void;
  onToggleAutoSplit: () => void;
  onChangeDefaultFilter: (filter: FilterMode) => void;
  onCapturedBlob: (blob: Blob) => Promise<void>;
  onImportFiles: (files: FileList) => Promise<void>;
  onClose: () => void;
}

const QUICK_FILTERS: Array<[FilterMode, string]> = [
  ['bw', 'S-B'],
  ['grayscale', 'Gri'],
  ['color', 'Renkli'],
  ['original', 'Orijinal'],
];

export function CaptureView({
  existingPages,
  autoCaptureEnabled,
  autoSplitEnabled,
  defaultFilter,
  isBusy,
  singleRetakeMode = false,
  onToggleAutoCapture,
  onToggleAutoSplit,
  onChangeDefaultFilter,
  onCapturedBlob,
  onImportFiles,
  onClose,
}: CaptureViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<AutoCaptureTracker>(new AutoCaptureTracker());
  const busyRef = useRef(isBusy);
  busyRef.current = isBusy;

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [flash, setFlash] = useState(false);
  const [status, setStatus] = useState<AutoCaptureStatus | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        const isInsecure =
          typeof window !== 'undefined' &&
          !window.isSecureContext &&
          window.location.hostname !== 'localhost' &&
          window.location.hostname !== '127.0.0.1';
        setCameraError(
          isInsecure
            ? 'iPhone Safari canlı kamerası için HTTPS gereklidir. Aşağıdaki yerel Kamera / Galeri düğmesini kullanabilir veya "npm run dev:https" ile açabilirsiniz.'
            : 'Bu tarayıcıda canlı kamera akışı kullanılamıyor. Aşağıdaki Kamera / Fotoğraf Seç düğmesiyle devam edebilirsiniz.',
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
          audio: false,
        });
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
          setCameraError(null);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
          setCameraError(
            'Kamera izni verilmedi. Ayarlardan izin verebilir veya aşağıdaki fotoğraf seçme alternatifiyle devam edebilirsiniz.',
          );
        } else {
          setCameraError(
            'Kamera başlatılamadı (HTTPS gerekebilir veya arka kamera bulunamadı). Aşağıdaki yerel Kamera / Galeri düğmesini kullanabilirsiniz.',
          );
        }
      }
    }

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [stopCamera]);

  const triggerCapture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !cameraReady || busyRef.current) return;
    try {
      setFlash(true);
      setTimeout(() => setFlash(false), 120);
      const { blob } = await captureVideoPhotoBlob(video, 0.92);
      await onCapturedBlob(blob);
      if (singleRetakeMode) {
        stopCamera();
        onClose();
      }
    } catch (err) {
      console.error(err);
    }
  }, [cameraReady, onCapturedBlob, singleRetakeMode, stopCamera, onClose]);

  useEffect(() => {
    if (!cameraReady) return;
    const tracker = trackerRef.current;
    tracker.reset();

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || busyRef.current) return;
      const frame = grabVideoFrame(video, 160);
      if (!frame) return;
      const gray = toGrayscale(frame);
      const next = tracker.update(gray, performance.now());
      setStatus(next);
      if (autoCaptureEnabled && next.shouldTrigger) {
        void triggerCapture();
      }
    }, 200);

    return () => {
      window.clearInterval(timer);
    };
  }, [cameraReady, autoCaptureEnabled, triggerCapture]);

  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    autoCaptureEnabled && status ? ringCircumference * (1 - status.progress) : ringCircumference;
  const latestPage = existingPages.length > 0 ? existingPages[existingPages.length - 1] : null;

  return (
    <div className="capture-overlay">
      <div className="capture-top">
        <button
          type="button"
          className="toggle-pill"
          onClick={() => {
            stopCamera();
            onClose();
          }}
        >
          <X size={16} /> Kapat
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {!singleRetakeMode && (
            <button
              type="button"
              className={`toggle-pill ${autoSplitEnabled ? 'active' : ''}`}
              onClick={onToggleAutoSplit}
              title="Açık defterin iki sayfasını otomatik ayır"
            >
              <BookOpen size={14} /> Çift Sayfa
            </button>
          )}
          <button
            type="button"
            className={`toggle-pill ${autoCaptureEnabled ? 'active' : ''}`}
            onClick={onToggleAutoCapture}
            title="Net ve sabitken otomatik çek"
          >
            <Sparkles size={14} /> Oto
          </button>
        </div>
      </div>

      <div className="capture-stage">
        {!cameraError ? (
          <>
            <video ref={videoRef} className="capture-video" playsInline muted autoPlay />
            <div className="capture-viewfinder">
              <span className="viewfinder-corner tl" />
              <span className="viewfinder-corner tr" />
              <span className="viewfinder-corner bl" />
              <span className="viewfinder-corner br" />
              {autoSplitEnabled && !singleRetakeMode && (
                <div className="book-spine-guide">
                  <span className="book-side-label left">Sol Sayfa</span>
                  <span className="book-side-label right">Sağ Sayfa</span>
                </div>
              )}
            </div>
            {flash && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: '#fff',
                  opacity: 0.72,
                  pointerEvents: 'none',
                }}
              />
            )}
            {status && (
              <div className={`capture-hud-msg ${status.isSharp ? 'sharp' : 'blur'}`}>
                {status.isSharp ? (
                  <Check size={14} color="#2dd4bf" />
                ) : (
                  <AlertCircle size={14} color="#fbbf24" />
                )}
                <span>
                  {autoCaptureEnabled
                    ? status.message
                    : status.isSharp
                      ? `Net görüntü (${Math.round(status.sharpness)})`
                      : 'Bulanık — sabit tutun'}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="capture-fallback">
            <Camera size={42} color="#38bdf8" />
            <h3>Yerel Kamera veya Galeri</h3>
            <p>{cameraError}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="btn btn-accent" style={{ cursor: 'pointer' }}>
                <Camera size={18} /> Cihaz Kamerasını Aç
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      await onCapturedBlob(f);
                      if (singleRetakeMode) onClose();
                    }
                    e.target.value = '';
                  }}
                />
              </label>
              <label
                className="btn btn-secondary"
                style={{ cursor: 'pointer', background: '#1e293b', color: '#fff', borderColor: '#475569' }}
              >
                <ImagePlus size={18} /> Galeriden Çoklu Fotoğraf Seç
                <input
                  type="file"
                  accept="image/*"
                  multiple={!singleRetakeMode}
                  hidden
                  onChange={async (e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      await onImportFiles(e.target.files);
                      if (singleRetakeMode) onClose();
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="capture-bottom">
        {/* Quick filter mode strip like CamScanner */}
        {!singleRetakeMode && (
          <div className="capture-filter-strip">
            {QUICK_FILTERS.map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`capture-filter-chip ${defaultFilter === mode ? 'active' : ''}`}
                onClick={() => onChangeDefaultFilter(mode)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="shutter-row">
          <label className="capture-side-btn" style={{ cursor: 'pointer' }}>
            <ImagePlus size={23} />
            <span>Galeri</span>
            <input
              type="file"
              accept="image/*"
              multiple={!singleRetakeMode}
              hidden
              onChange={async (e) => {
                if (e.target.files && e.target.files.length > 0) {
                  await onImportFiles(e.target.files);
                  if (singleRetakeMode) onClose();
                }
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            className="shutter-btn"
            onClick={() => void triggerCapture()}
            disabled={!cameraReady || isBusy}
            aria-label="Fotoğraf çek"
          >
            {autoCaptureEnabled && (
              <svg className="shutter-ring" viewBox="0 0 88 88">
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="4"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>

          {singleRetakeMode ? (
            <button
              type="button"
              className="capture-side-btn"
              onClick={() => {
                stopCamera();
                onClose();
              }}
            >
              <X size={22} />
              <span>İptal</span>
            </button>
          ) : (
            <button
              type="button"
              className="capture-done-stack"
              onClick={() => {
                stopCamera();
                onClose();
              }}
            >
              {existingPages.length > 0 && (
                <span className="capture-done-badge">{existingPages.length}</span>
              )}
              {latestPage && (
                <div className="capture-done-thumb">
                  <BlobImage blob={latestPage.thumbnailBlob} alt="Son sayfa" />
                </div>
              )}
              <span>Bitti</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
