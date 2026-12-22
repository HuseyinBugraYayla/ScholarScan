import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Crop,
  Eye,
  Hand,
  Redo2,
  RotateCcw,
  RotateCw,
  ScanText,
  Sliders,
  Sparkles,
  Undo2,
  Waves,
  X,
} from 'lucide-react';
import type {
  CurveConfig,
  EnhanceParams,
  FilterMode,
  Quad,
  RotationDeg,
  ScanPage,
} from '../types/models.ts';
import { clamp } from '../cv/types.ts';
import { detectDocumentQuad } from '../cv/edgeDetect.ts';
import { estimatePageCurvature } from '../cv/dewarp.ts';
import { blobToImageBuffer } from '../cv/imageIO.ts';
import { computeLoupeTransform } from '../lib/loupeMath.ts';
import { runLocalOcrOnBlob } from '../ocr/localOcr.ts';
import { BlobImage } from './BlobImage.tsx';

interface PageEditorModalProps {
  page: ScanPage;
  isBusy: boolean;
  onSaveEdits: (patch: Partial<Pick<ScanPage, 'rotation' | 'quad' | 'curve' | 'filter' | 'enhance' | 'splitHalf'>>) => Promise<void>;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;
  onResetOriginal: () => Promise<void>;
  onSplitDoublePage: () => Promise<void>;
  onSaveOcr: (ocr: NonNullable<ScanPage['ocr']>) => Promise<void>;
  onClose: () => void;
}

type EditorTab = 'crop' | 'filter' | 'dewarp' | 'ocr';

const CORNER_LABELS = ['Sol Üst', 'Sağ Üst', 'Sağ Alt', 'Sol Alt'];
const LOUPE_SIZE = 124;
const LOUPE_ZOOM = 3.2;

export function PageEditorModal({
  page,
  isBusy,
  onSaveEdits,
  onUndo,
  onRedo,
  onResetOriginal,
  onSplitDoublePage,
  onSaveOcr,
  onClose,
}: PageEditorModalProps) {
  const [tab, setTab] = useState<EditorTab>('crop');
  const [quad, setQuad] = useState<Quad>(() => page.quad.map((p) => ({ x: p.x, y: p.y })) as Quad);
  const [rotation, setRotation] = useState<RotationDeg>(page.rotation);
  const [filter, setFilter] = useState<FilterMode>(page.filter);
  const [enhance, setEnhance] = useState<EnhanceParams>({ ...page.enhance });
  const [curve, setCurve] = useState<CurveConfig>({ ...page.curve });
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [loupeState, setLoupeState] = useState<{
    index: number;
    clientX: number;
    clientY: number;
    nx: number;
    ny: number;
    imgW: number;
    imgH: number;
  } | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 300, h: 400 });
  const [origUrl, setOrigUrl] = useState<string | null>(null);
  const [showCompareOriginal, setShowCompareOriginal] = useState(false);

  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [ocrStatus, setOcrStatus] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setQuad(page.quad.map((p) => ({ x: p.x, y: p.y })) as Quad);
    setRotation(page.rotation);
    setFilter(page.filter);
    setEnhance({ ...page.enhance });
    setCurve({ ...page.curve });
  }, [page]);

  useEffect(() => {
    const u = URL.createObjectURL(page.originalBlob);
    setOrigUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [page.originalBlob]);

  // Measure EXACT rendered <img> box so SVG overlay & loupe share identical pixel coordinates
  useEffect(() => {
    const measure = () => {
      const el = imgRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        setImgSize({ w: r.width, h: r.height });
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined' && imgRef.current) {
      const ro = new ResizeObserver(measure);
      ro.observe(imgRef.current);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [origUrl, tab]);

  const updateCornerFromClient = (index: number, clientX: number, clientY: number) => {
    const el = imgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
    setImgSize({ w: rect.width, h: rect.height });
    setQuad((prev) => {
      const next = prev.map((p) => ({ x: p.x, y: p.y })) as Quad;
      next[index] = { x: nx, y: ny };
      return next;
    });
    setLoupeState({
      index,
      clientX,
      clientY,
      nx,
      ny,
      imgW: rect.width,
      imgH: rect.height,
    });
  };

  const handlePointerDown = (index: number, e: React.PointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragIdx(index);
    updateCornerFromClient(index, e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIdx === null) return;
    e.preventDefault();
    updateCornerFromClient(dragIdx, e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    setDragIdx(null);
    setLoupeState(null);
  };

  const handleAutoDetect = async () => {
    setLocalError(null);
    try {
      const { buffer } = await blobToImageBuffer(page.originalBlob, 800);
      const res = detectDocumentQuad(buffer);
      setQuad(res.quad);
    } catch {
      setLocalError('Otomatik kenar algılama sırasında hata oluştu.');
    }
  };

  const handleAutoCurvature = async () => {
    setLocalError(null);
    try {
      const { buffer } = await blobToImageBuffer(page.processedBlob, 600);
      const est = estimatePageCurvature(buffer);
      setCurve({
        enabled: true,
        topBow: est.topBow,
        bottomBow: est.bottomBow,
        spineStretch: est.spineSide === 'none' ? 0 : 0.35,
        spineSide: est.spineSide,
      });
    } catch {
      setLocalError('Eğrilik analizi sırasında hata oluştu.');
    }
  };

  const handleRunOcr = async () => {
    setLocalError(null);
    setOcrProgress(0.02);
    setOcrStatus('Yerel OCR hazırlanıyor...');
    try {
      const result = await runLocalOcrOnBlob(
        page.processedBlob,
        page.processedWidth,
        page.processedHeight,
        'tur+eng',
        (prog, st) => {
          setOcrProgress(prog);
          setOcrStatus(st);
        },
      );
      await onSaveOcr(result);
      setOcrProgress(null);
      setOcrStatus('');
    } catch (err) {
      setOcrProgress(null);
      setOcrStatus('');
      setLocalError(
        `Yerel OCR çalıştırılamadı: ${err instanceof Error ? err.message : 'Bilinmeyen hata'}`,
      );
    }
  };

  const handleApply = async () => {
    await onSaveEdits({ quad, rotation, filter, enhance, curve });
  };

  // True 1:1 pixel coordinates in the exact rendered image box (zero elliptical distortion!)
  const iw = imgSize.w;
  const ih = imgSize.h;
  const px = (p: { x: number; y: number }) => ({ x: p.x * iw, y: p.y * ih });
  const pts = quad.map(px);
  const polyPts = pts.map((p) => `${p.x},${p.y}`).join(' ');

  const avgH =
    (Math.hypot(pts[3].x - pts[0].x, pts[3].y - pts[0].y) +
      Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y)) *
    0.5;
  const topCtrlX = (pts[0].x + pts[1].x) * 0.5;
  const topCtrlY = (pts[0].y + pts[1].y) * 0.5 + curve.topBow * avgH * 2;
  const botCtrlX = (pts[3].x + pts[2].x) * 0.5;
  const botCtrlY = (pts[3].y + pts[2].y) * 0.5 + curve.bottomBow * avgH * 2;

  // Compute exact pixel-centered loupe transform & local zoomed corner guide vectors
  const loupeTx = loupeState
    ? computeLoupeTransform(
        loupeState.nx,
        loupeState.ny,
        loupeState.imgW,
        loupeState.imgH,
        LOUPE_SIZE,
        LOUPE_ZOOM,
        loupeState.clientX,
        loupeState.clientY,
        window.innerWidth,
        window.innerHeight,
      )
    : null;

  let loupeEdgeLines: Array<{ x2: number; y2: number }> = [];
  if (loupeState) {
    const idx = loupeState.index;
    const prevP = quad[(idx + 3) % 4];
    const nextP = quad[(idx + 1) % 4];
    const half = LOUPE_SIZE * 0.5;
    loupeEdgeLines = [prevP, nextP].map((np) => ({
      x2: half + (np.x - loupeState.nx) * loupeState.imgW * LOUPE_ZOOM,
      y2: half + (np.y - loupeState.ny) * loupeState.imgH * LOUPE_ZOOM,
    }));
  }

  const canUndo = page.historyIndex > 0;
  const canRedo = page.historyIndex < page.history.length - 1;

  return (
    <div className="editor-overlay">
      <div className="editor-header">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          <X size={18} /> Kapat
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn-icon"
            style={{ width: 34, height: 34, minHeight: 34 }}
            disabled={!canUndo || isBusy}
            onClick={() => void onUndo()}
            title="Geri Al"
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="btn-icon"
            style={{ width: 34, height: 34, minHeight: 34 }}
            disabled={!canRedo || isBusy}
            onClick={() => void onRedo()}
            title="Yinele"
          >
            <Redo2 size={16} />
          </button>
          <button
            type="button"
            className="btn-icon"
            style={{ width: 34, height: 34, minHeight: 34 }}
            disabled={isBusy}
            onClick={() => void onResetOriginal()}
            title="Orijinal görüntüye sıfırla"
          >
            <RotateCcw size={16} />
          </button>
        </div>

        <button type="button" className="btn btn-primary btn-sm" disabled={isBusy} onClick={() => void handleApply()}>
          <Check size={16} /> {isBusy ? 'İşleniyor...' : 'Uygula'}
        </button>
      </div>

      {/* Main preview stage */}
      <div className="editor-stage">
        {tab === 'crop' || tab === 'dewarp' ? (
          <div className="crop-container">
            {origUrl && (
              <img
                ref={imgRef}
                src={origUrl}
                alt="Orijinal sayfa"
                onLoad={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  if (r.width > 1 && r.height > 1) setImgSize({ w: r.width, h: r.height });
                }}
              />
            )}
            <svg
              className="crop-svg"
              viewBox={`0 0 ${iw} ${ih}`}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              <path
                fill="rgba(5, 8, 15, 0.54)"
                fillRule="evenodd"
                d={`M0,0 H${iw} V${ih} H0 Z M${pts[0].x},${pts[0].y} L${pts[1].x},${pts[1].y} L${pts[2].x},${pts[2].y} L${pts[3].x},${pts[3].y} Z`}
              />
              <polygon
                points={polyPts}
                fill="rgba(56, 189, 248, 0.08)"
                stroke="#38bdf8"
                strokeWidth="2.2"
              />
              {curve.enabled && (
                <>
                  <path
                    d={`M${pts[0].x},${pts[0].y} Q${topCtrlX},${topCtrlY} ${pts[1].x},${pts[1].y}`}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.4"
                    strokeDasharray="7 5"
                  />
                  <path
                    d={`M${pts[3].x},${pts[3].y} Q${botCtrlX},${botCtrlY} ${pts[2].x},${pts[2].y}`}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.4"
                    strokeDasharray="7 5"
                  />
                </>
              )}
              {pts.map((p, idx) => (
                <g key={idx}>
                  {/* Large invisible touch target for effortless finger dragging */}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="24"
                    fill="rgba(14, 165, 233, 0.22)"
                    stroke="#ffffff"
                    strokeWidth="2.2"
                    style={{ cursor: 'grab', touchAction: 'none' }}
                    aria-label={CORNER_LABELS[idx]}
                    onPointerDown={(e) => handlePointerDown(idx, e)}
                  />
                  {/* Exact center dot */}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="3.5"
                    fill="#38bdf8"
                    stroke="#0f172a"
                    strokeWidth="1"
                    pointerEvents="none"
                  />
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <div style={{ maxWidth: '100%', maxHeight: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {showCompareOriginal && origUrl ? (
              <img
                src={origUrl}
                alt="Orijinal fotoğraf"
                style={{ maxWidth: '100%', maxHeight: '56dvh', borderRadius: 6, boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}
              />
            ) : (
              <BlobImage
                blob={page.processedBlob}
                alt="İşlenmiş sayfa önizlemesi"
                className="editor-processed-preview"
              />
            )}
            <style>{`.editor-processed-preview { max-width: 100%; max-height: 56dvh; border-radius: 6px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }`}</style>

            {tab === 'filter' && (
              <button
                type="button"
                className={`compare-pill ${showCompareOriginal ? 'active' : ''}`}
                onPointerDown={() => setShowCompareOriginal(true)}
                onPointerUp={() => setShowCompareOriginal(false)}
                onPointerLeave={() => setShowCompareOriginal(false)}
                onPointerCancel={() => setShowCompareOriginal(false)}
              >
                <Eye size={15} />
                {showCompareOriginal ? 'Orijinal Gösteriliyor' : 'Basılı Tut: Orijinal'}
              </button>
            )}
          </div>
        )}

        {/* Pixel-exact magnifying loupe with true SVG center crosshair & zoomed edge lines */}
        {loupeState && loupeTx && origUrl && (
          <div
            className="loupe"
            style={{
              width: LOUPE_SIZE,
              height: LOUPE_SIZE,
              left: loupeTx.screenLeft,
              top: loupeTx.screenTop,
              backgroundImage: `url(${origUrl})`,
              backgroundSize: `${loupeTx.bgWidth}px ${loupeTx.bgHeight}px`,
              backgroundPosition: `${loupeTx.bgPosX}px ${loupeTx.bgPosY}px`,
              backgroundRepeat: 'no-repeat',
            }}
          >
            <svg className="loupe-svg" viewBox={`0 0 ${LOUPE_SIZE} ${LOUPE_SIZE}`}>
              {loupeEdgeLines.map((ln, i) => (
                <line
                  key={i}
                  x1={LOUPE_SIZE * 0.5}
                  y1={LOUPE_SIZE * 0.5}
                  x2={ln.x2}
                  y2={ln.y2}
                  stroke="#38bdf8"
                  strokeWidth="2"
                  strokeOpacity="0.9"
                />
              ))}
              <line
                x1={LOUPE_SIZE * 0.5 - 14}
                y1={LOUPE_SIZE * 0.5}
                x2={LOUPE_SIZE * 0.5 + 14}
                y2={LOUPE_SIZE * 0.5}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <line
                x1={LOUPE_SIZE * 0.5}
                y1={LOUPE_SIZE * 0.5 - 14}
                x2={LOUPE_SIZE * 0.5}
                y2={LOUPE_SIZE * 0.5 + 14}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <line
                x1={LOUPE_SIZE * 0.5 - 12}
                y1={LOUPE_SIZE * 0.5}
                x2={LOUPE_SIZE * 0.5 + 12}
                y2={LOUPE_SIZE * 0.5}
                stroke="#0ea5e9"
                strokeWidth="1.4"
              />
              <line
                x1={LOUPE_SIZE * 0.5}
                y1={LOUPE_SIZE * 0.5 - 12}
                x2={LOUPE_SIZE * 0.5}
                y2={LOUPE_SIZE * 0.5 + 12}
                stroke="#0ea5e9"
                strokeWidth="1.4"
              />
              <circle
                cx={LOUPE_SIZE * 0.5}
                cy={LOUPE_SIZE * 0.5}
                r="2.5"
                fill="#0ea5e9"
                stroke="#fff"
                strokeWidth="1"
              />
            </svg>
          </div>
        )}
      </div>

      {/* Bottom Editing Controls */}
      <div className="editor-panel">
        {localError && (
          <div className="info-banner warning" style={{ marginBottom: 0, padding: '7px 10px' }}>
            {localError}
          </div>
        )}

        <div className="tabs-row">
          <button type="button" className={`tab-btn ${tab === 'crop' ? 'active' : ''}`} onClick={() => setTab('crop')}>
            <Crop size={14} style={{ verticalAlign: -2, marginRight: 4 }} /> Kırp
          </button>
          <button type="button" className={`tab-btn ${tab === 'filter' ? 'active' : ''}`} onClick={() => setTab('filter')}>
            <Sliders size={14} style={{ verticalAlign: -2, marginRight: 4 }} /> Filtre
          </button>
          <button type="button" className={`tab-btn ${tab === 'dewarp' ? 'active' : ''}`} onClick={() => setTab('dewarp')}>
            <Waves size={14} style={{ verticalAlign: -2, marginRight: 4 }} /> vFlat
          </button>
          <button type="button" className={`tab-btn ${tab === 'ocr' ? 'active' : ''}`} onClick={() => setTab('ocr')}>
            <ScanText size={14} style={{ verticalAlign: -2, marginRight: 4 }} /> OCR
          </button>
        </div>

        {tab === 'crop' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Büyüteç merkezi ile nokta <strong>piksel-birebir</strong> eşleşir. Kaydetmek için <strong>Uygula</strong>'ya dokunun.
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleAutoDetect()}>
                <Sparkles size={14} /> Otomatik Algıla
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  setQuad([
                    { x: 0, y: 0 },
                    { x: 1, y: 0 },
                    { x: 1, y: 1 },
                    { x: 0, y: 1 },
                  ])
                }
              >
                Tam Sayfa
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRotation((r) => (((r + 90) % 360) as RotationDeg))}
              >
                <RotateCw size={14} /> 90° ({rotation}°)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  if (confirm('Bu sayfa sol ve sağ olarak iki ayrı sayfaya bölünsün mü?')) {
                    void onSplitDoublePage();
                  }
                }}
              >
                <BookOpen size={14} /> İki Sayfaya Böl
              </button>
            </div>
          </div>
        )}

        {tab === 'filter' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="option-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {(
                [
                  ['bw', 'Siyah-Beyaz'],
                  ['grayscale', 'Gri'],
                  ['color', 'Renkli'],
                  ['original', 'Orijinal'],
                ] as Array<[FilterMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`tab-btn ${filter === mode ? 'active' : ''}`}
                  onClick={() => setFilter(mode)}
                >
                  {label}
                </button>
              ))}
            </div>

            {filter !== 'original' && (
              <>
                <label className="slider-row">
                  <span>Gölge Azaltma</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={enhance.shadowRemoval}
                    onChange={(e) => setEnhance((p) => ({ ...p, shadowRemoval: Number(e.target.value) }))}
                  />
                  <span>{enhance.shadowRemoval}%</span>
                </label>
                <label className="slider-row">
                  <span>Kontrast</span>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    value={enhance.contrast}
                    onChange={(e) => setEnhance((p) => ({ ...p, contrast: Number(e.target.value) }))}
                  />
                  <span>{enhance.contrast}</span>
                </label>
                <label className="slider-row">
                  <span>Parlaklık</span>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    value={enhance.brightness}
                    onChange={(e) => setEnhance((p) => ({ ...p, brightness: Number(e.target.value) }))}
                  />
                  <span>{enhance.brightness}</span>
                </label>
                <label className="checkbox-row">
                  <span>Kurşun Kalem &amp; İndis Koruma</span>
                  <input
                    type="checkbox"
                    checked={enhance.pencilProtection}
                    onChange={(e) => setEnhance((p) => ({ ...p, pencilProtection: e.target.checked }))}
                  />
                </label>
                <label className="checkbox-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Hand size={15} /> Görünür Parmakları Temizle (vFlat)
                  </span>
                  <input
                    type="checkbox"
                    checked={enhance.removeFingers}
                    onChange={(e) => setEnhance((p) => ({ ...p, removeFingers: e.target.checked }))}
                  />
                </label>
              </>
            )}
          </div>
        )}

        {tab === 'dewarp' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAutoCurvature()}>
                <Sparkles size={14} /> vFlat Otomatik Düzleştir
              </button>
              <label className="checkbox-row" style={{ flex: 1, minWidth: 180, padding: '6px 10px' }}>
                <span style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Hand size={14} /> Parmak Temizle
                </span>
                <input
                  type="checkbox"
                  checked={enhance.removeFingers}
                  onChange={(e) => setEnhance((p) => ({ ...p, removeFingers: e.target.checked }))}
                />
              </label>
            </div>
            <label className="checkbox-row">
              <span>Eğri Sayfa Düzleştirme (Dewarping)</span>
              <input
                type="checkbox"
                checked={curve.enabled}
                onChange={(e) => setCurve((c) => ({ ...c, enabled: e.target.checked }))}
              />
            </label>
            {curve.enabled && (
              <>
                <label className="slider-row">
                  <span>Üst Eğrilik</span>
                  <input
                    type="range"
                    min={-15}
                    max={15}
                    step={0.5}
                    value={curve.topBow * 100}
                    onChange={(e) => setCurve((c) => ({ ...c, topBow: Number(e.target.value) / 100 }))}
                  />
                  <span>{(curve.topBow * 100).toFixed(1)}</span>
                </label>
                <label className="slider-row">
                  <span>Alt Eğrilik</span>
                  <input
                    type="range"
                    min={-15}
                    max={15}
                    step={0.5}
                    value={curve.bottomBow * 100}
                    onChange={(e) => setCurve((c) => ({ ...c, bottomBow: Number(e.target.value) / 100 }))}
                  />
                  <span>{(curve.bottomBow * 100).toFixed(1)}</span>
                </label>
                <label className="slider-row">
                  <span>Sırt Esnetme</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(curve.spineStretch * 100)}
                    onChange={(e) =>
                      setCurve((c) => ({
                        ...c,
                        spineStretch: Number(e.target.value) / 100,
                        spineSide: Number(e.target.value) > 0 && c.spineSide === 'none' ? 'left' : c.spineSide,
                      }))
                    }
                  />
                  <span>{Math.round(curve.spineStretch * 100)}%</span>
                </label>
                <div className="tabs-row">
                  {(
                    [
                      ['none', 'Yok'],
                      ['left', 'Sol Sırt'],
                      ['right', 'Sağ Sırt'],
                      ['both', 'İki Yan'],
                    ] as Array<[CurveConfig['spineSide'], string]>
                  ).map(([side, label]) => (
                    <button
                      key={side}
                      type="button"
                      className={`tab-btn ${curve.spineSide === side ? 'active' : ''}`}
                      onClick={() => setCurve((c) => ({ ...c, spineSide: side }))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'ocr' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Tamamen çevrimdışı Türkçe + İngilizce yerel metin tanıma. Matematiksel denklemler veya düşük güvenli el yazısı bozulmaz; orijinal görüntü korunur.
            </span>

            {ocrProgress !== null ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{ocrStatus}</span>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.round(ocrProgress * 100)}%` }} />
                </div>
              </div>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleRunOcr()} disabled={isBusy}>
                <ScanText size={15} /> {page.ocr ? 'OCR Yeniden Çalıştır (TR+EN)' : 'Bu Sayfada Yerel OCR Çalıştır (TR+EN)'}
              </button>
            )}

            {page.ocr && (
              <>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Güvenli metin satırı: <strong>{page.ocr.acceptedLines.length}</strong> · Atlanan denklem/düşük güvenli satır:{' '}
                  <strong>{page.ocr.skippedLines.length}</strong> (orijinal sayfa korundu)
                </div>
                <div className="ocr-box">
                  {page.ocr.plainText || '(Güvenilir düz metin satırı bulunamadı — orijinal sayfa görüntüsü korundu.)'}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
