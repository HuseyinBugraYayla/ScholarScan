export interface Point2D {
  /** Normalized 0..1 relative to original image width */
  x: number;
  /** Normalized 0..1 relative to original image height */
  y: number;
}

/** Order: top-left, top-right, bottom-right, bottom-left */
export type Quad = [Point2D, Point2D, Point2D, Point2D];

export type FilterMode = 'original' | 'color' | 'grayscale' | 'bw';

export type SplitHalf = 'full' | 'left' | 'right';

export type RotationDeg = 0 | 90 | 180 | 270;

export interface EnhanceParams {
  /** 0..100 — strength of illumination normalization (shadow removal) */
  shadowRemoval: number;
  /** -50..+50 — tonal contrast adjustment */
  contrast: number;
  /** -50..+50 — exposure/brightness adjustment */
  brightness: number;
  /** Preserves faint graphite pencil lines, subscripts, minus signs, and thin graph axes */
  pencilProtection: boolean;
  /** 0..100 — subtle sharpening strength */
  sharpness: number;
  /** vFlat-style automatic removal of fingers touching page margins */
  removeFingers: boolean;
}

export interface CurveConfig {
  /** Enabled curved mesh dewarping */
  enabled: boolean;
  /** -0.18..+0.18 — vertical bow of top page edge (fraction of page height) */
  topBow: number;
  /** -0.18..+0.18 — vertical bow of bottom page edge (fraction of page height) */
  bottomBow: number;
  /** 0..1 — horizontal arc-length unfolding strength near book spine */
  spineStretch: number;
  /** Which vertical side rests near the curved notebook binding */
  spineSide: 'none' | 'left' | 'right' | 'both';
}

export interface OcrLine {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  reason?: 'math_suspected' | 'low_confidence' | 'fragmented';
}

export interface OcrResult {
  /** Only safe high-confidence prose lines (never mangled formulas) */
  acceptedLines: OcrLine[];
  /** Math equations or low-confidence handwritten lines intentionally skipped */
  skippedLines: OcrLine[];
  /** Joined searchable text of acceptedLines */
  plainText: string;
  /** Image width/height at which bbox coordinates were measured */
  sourceWidth: number;
  sourceHeight: number;
  lang: string;
  processedAt: number;
}

export interface PageEditSnapshot {
  rotation: RotationDeg;
  quad: Quad;
  curve: CurveConfig;
  filter: FilterMode;
  enhance: EnhanceParams;
  splitHalf: SplitHalf;
}

export interface Course {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export interface ScanDocument {
  id: string;
  title: string;
  courseId: string;
  /** YYYY-MM-DD */
  date: string;
  pageIds: string[];
  createdAt: number;
  updatedAt: number;
  lastExportedAt?: number;
  isDraft: boolean;
}

export interface ScanPage {
  id: string;
  documentId: string;
  /** Never mutated after import/capture */
  originalBlob: Blob;
  /** Rendered output after crop/dewarp/rotate/enhance */
  processedBlob: Blob;
  /** Lightweight preview <= 360px */
  thumbnailBlob: Blob;
  originalWidth: number;
  originalHeight: number;
  processedWidth: number;
  processedHeight: number;
  rotation: RotationDeg;
  quad: Quad;
  curve: CurveConfig;
  filter: FilterMode;
  enhance: EnhanceParams;
  splitHalf: SplitHalf;
  autoDetectConfidence?: number;
  blurWarning?: boolean;
  fingersRemovedCount?: number;
  autoFlattened?: boolean;
  ocr?: OcrResult;
  history: PageEditSnapshot[];
  historyIndex: number;
  createdAt: number;
}

export type PdfPageSize = 'a4' | 'original';
export type PdfQuality = 'high' | 'balanced' | 'compact';

export interface PdfExportOptions {
  pageSize: PdfPageSize;
  quality: PdfQuality;
  includeOcrLayer: boolean;
  addMargin: boolean;
  fileName?: string;
}

export type ImageExportFormat = 'jpeg' | 'png';

export interface ExportProgress {
  current: number;
  total: number;
  stage: 'preparing' | 'rendering' | 'embedding' | 'ocr' | 'finalizing';
  message: string;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  autoEdgeDetect: boolean;
  defaultFilter: FilterMode;
  autoCapture: boolean;
  autoSplitSpread: boolean;
  autoFlatten: boolean;
  autoFingerRemoval: boolean;
  defaultCourseId: string;
}

export const DEFAULT_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const DEFAULT_ENHANCE: EnhanceParams = {
  shadowRemoval: 70,
  contrast: 12,
  brightness: 0,
  pencilProtection: true,
  sharpness: 20,
  removeFingers: false,
};

export const DEFAULT_CURVE: CurveConfig = {
  enabled: false,
  topBow: 0,
  bottomBow: 0,
  spineStretch: 0,
  spineSide: 'none',
};

export function createSnapshotFromPage(page: Pick<ScanPage, 'rotation' | 'quad' | 'curve' | 'filter' | 'enhance' | 'splitHalf'>): PageEditSnapshot {
  return {
    rotation: page.rotation,
    quad: page.quad.map((p) => ({ x: p.x, y: p.y })) as Quad,
    curve: { ...page.curve },
    filter: page.filter,
    enhance: { ...page.enhance },
    splitHalf: page.splitHalf,
  };
}
