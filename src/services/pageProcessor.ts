import type {
  AppSettings,
  CurveConfig,
  EnhanceParams,
  FilterMode,
  PageEditSnapshot,
  Quad,
  RotationDeg,
  ScanPage,
  SplitHalf,
} from '../types/models.ts';
import {
  createSnapshotFromPage,
  DEFAULT_CURVE,
  DEFAULT_ENHANCE,
  DEFAULT_QUAD,
} from '../types/models.ts';
import { blobToImageBuffer, createThumbnailBlob, imageBufferToBlob } from '../cv/imageIO.ts';
import { detectDocumentQuad } from '../cv/edgeDetect.ts';
import { detectBookGutter } from '../cv/doublePageSplit.ts';
import { estimatePageCurvature } from '../cv/dewarp.ts';
import { computeSharpnessScore } from '../cv/cameraAssist.ts';
import { processImageBufferWithMeta } from '../cv/pipeline.ts';
import { warpPerspective } from '../cv/perspective.ts';
import { uid } from '../lib/memoryQueue.ts';

const MAX_PROCESS_DIM = 2100;
const BLUR_WARNING_THRESHOLD = 48;

export interface CreatePageOptions {
  documentId: string;
  originalBlob: Blob;
  settings: Pick<
    AppSettings,
    'autoEdgeDetect' | 'defaultFilter' | 'autoSplitSpread' | 'autoFlatten' | 'autoFingerRemoval'
  >;
  overrideSplitHalf?: SplitHalf;
  overrideQuad?: Quad;
  checkBlur?: boolean;
}

/**
 * Creates one (or two if an open double-page notebook spread is detected and autoSplitSpread is enabled)
 * ScanPage records while leaving originalBlob permanently untouched.
 */
export async function createPagesFromBlob(opts: CreatePageOptions): Promise<ScanPage[]> {
  const { buffer, naturalWidth, naturalHeight } = await blobToImageBuffer(opts.originalBlob, MAX_PROCESS_DIM);
  const sharpness = opts.checkBlur ? computeSharpnessScore(buffer) : 999;
  const blurWarning = opts.checkBlur ? sharpness < BLUR_WARNING_THRESHOLD : false;

  // Check if this is an open two-page spread
  if (!opts.overrideSplitHalf && opts.settings.autoSplitSpread) {
    const split = detectBookGutter(buffer, false);
    if (split.detected) {
      const left = await buildSinglePage(
        buffer,
        opts.originalBlob,
        opts.documentId,
        naturalWidth,
        naturalHeight,
        split.leftQuad,
        opts.settings.defaultFilter,
        'left',
        split.confidence,
        blurWarning,
        Boolean(opts.settings.autoFlatten),
        Boolean(opts.settings.autoFingerRemoval),
      );
      const right = await buildSinglePage(
        buffer,
        opts.originalBlob,
        opts.documentId,
        naturalWidth,
        naturalHeight,
        split.rightQuad,
        opts.settings.defaultFilter,
        'right',
        split.confidence,
        blurWarning,
        Boolean(opts.settings.autoFlatten),
        Boolean(opts.settings.autoFingerRemoval),
      );
      return [left, right];
    }
  }

  let quad: Quad = opts.overrideQuad
    ? (opts.overrideQuad.map((p) => ({ x: p.x, y: p.y })) as Quad)
    : (DEFAULT_QUAD.map((p) => ({ x: p.x, y: p.y })) as Quad);
  let confidence: number | undefined;

  if (!opts.overrideQuad && opts.settings.autoEdgeDetect) {
    const detected = detectDocumentQuad(buffer);
    quad = detected.quad;
    confidence = detected.confidence;
  }

  const page = await buildSinglePage(
    buffer,
    opts.originalBlob,
    opts.documentId,
    naturalWidth,
    naturalHeight,
    quad,
    opts.settings.defaultFilter,
    opts.overrideSplitHalf ?? 'full',
    confidence,
    blurWarning,
    Boolean(opts.settings.autoFlatten),
    Boolean(opts.settings.autoFingerRemoval),
  );
  return [page];
}

async function buildSinglePage(
  sourceBuffer: { width: number; height: number; data: Uint8ClampedArray },
  originalBlob: Blob,
  documentId: string,
  naturalWidth: number,
  naturalHeight: number,
  quad: Quad,
  filter: FilterMode,
  splitHalf: SplitHalf,
  autoDetectConfidence: number | undefined,
  blurWarning: boolean,
  autoFlatten = false,
  autoFingerRemoval = false,
): Promise<ScanPage> {
  const rotation: RotationDeg = 0;
  let curve: CurveConfig = { ...DEFAULT_CURVE };
  let autoFlattened = false;

  // vFlat automatic curved-page flattening detection
  if (autoFlatten) {
    const preview = warpPerspective(sourceBuffer, quad, 360, 480);
    const est = estimatePageCurvature(preview);
    const mag = Math.max(Math.abs(est.topBow), Math.abs(est.bottomBow));
    if (mag >= 0.018 && est.confidence >= 0.45) {
      curve = {
        enabled: true,
        topBow: est.topBow,
        bottomBow: est.bottomBow,
        spineStretch: est.spineSide === 'none' ? 0 : 0.3,
        spineSide: est.spineSide,
      };
      autoFlattened = true;
    }
  }

  const enhance: EnhanceParams = {
    ...DEFAULT_ENHANCE,
    removeFingers: autoFingerRemoval,
  };

  const { buffer: processedBuf, fingersRemoved } = processImageBufferWithMeta(sourceBuffer, {
    quad,
    curve,
    rotation,
    filter,
    enhance,
    maxDimension: MAX_PROCESS_DIM,
  });

  const processedBlob = await imageBufferToBlob(processedBuf, 'image/jpeg', 0.88);
  const thumbnailBlob = await createThumbnailBlob(processedBlob, 340, 0.72);

  const snapshot: PageEditSnapshot = {
    rotation,
    quad: quad.map((p) => ({ x: p.x, y: p.y })) as Quad,
    curve: { ...curve },
    filter,
    enhance: { ...enhance },
    splitHalf,
  };

  return {
    id: uid('page'),
    documentId,
    originalBlob,
    processedBlob,
    thumbnailBlob,
    originalWidth: naturalWidth,
    originalHeight: naturalHeight,
    processedWidth: processedBuf.width,
    processedHeight: processedBuf.height,
    rotation,
    quad: quad.map((p) => ({ x: p.x, y: p.y })) as Quad,
    curve,
    filter,
    enhance,
    splitHalf,
    autoDetectConfidence,
    blurWarning,
    fingersRemovedCount: fingersRemoved,
    autoFlattened,
    history: [snapshot],
    historyIndex: 0,
    createdAt: Date.now(),
  };
}

/**
 * Re-renders a page from its immutable originalBlob using updated edit parameters,
 * and pushes a new undo snapshot onto page.history.
 */
export async function applyEditsToPage(
  page: ScanPage,
  patch: Partial<Pick<ScanPage, 'rotation' | 'quad' | 'curve' | 'filter' | 'enhance' | 'splitHalf'>>,
  recordHistory = true,
): Promise<ScanPage> {
  const nextRotation = patch.rotation ?? page.rotation;
  const nextQuad = (patch.quad ?? page.quad).map((p) => ({ x: p.x, y: p.y })) as Quad;
  const nextCurve: CurveConfig = { ...(patch.curve ?? page.curve) };
  const nextFilter: FilterMode = patch.filter ?? page.filter;
  const nextEnhance: EnhanceParams = { ...(patch.enhance ?? page.enhance) };
  const nextSplitHalf: SplitHalf = patch.splitHalf ?? page.splitHalf;

  const { buffer } = await blobToImageBuffer(page.originalBlob, MAX_PROCESS_DIM);
  const { buffer: processedBuf, fingersRemoved } = processImageBufferWithMeta(buffer, {
    quad: nextQuad,
    curve: nextCurve,
    rotation: nextRotation,
    filter: nextFilter,
    enhance: nextEnhance,
    maxDimension: MAX_PROCESS_DIM,
  });

  const processedBlob = await imageBufferToBlob(processedBuf, 'image/jpeg', 0.88);
  const thumbnailBlob = await createThumbnailBlob(processedBlob, 340, 0.72);

  let history = page.history;
  let historyIndex = page.historyIndex;
  if (recordHistory) {
    const trimmed = page.history.slice(0, page.historyIndex + 1);
    trimmed.push({
      rotation: nextRotation,
      quad: nextQuad.map((p) => ({ x: p.x, y: p.y })) as Quad,
      curve: { ...nextCurve },
      filter: nextFilter,
      enhance: { ...nextEnhance },
      splitHalf: nextSplitHalf,
    });
    // Cap undo history to keep IndexedDB lean
    if (trimmed.length > 20) {
      trimmed.shift();
    }
    history = trimmed;
    historyIndex = trimmed.length - 1;
  }

  return {
    ...page,
    processedBlob,
    thumbnailBlob,
    processedWidth: processedBuf.width,
    processedHeight: processedBuf.height,
    rotation: nextRotation,
    quad: nextQuad,
    curve: nextCurve,
    filter: nextFilter,
    enhance: nextEnhance,
    splitHalf: nextSplitHalf,
    fingersRemovedCount: fingersRemoved,
    autoFlattened: nextCurve.enabled,
    history,
    historyIndex,
  };
}

/** Splits an existing page manually into two separate left/right pages preserving originalBlob. */
export async function splitPageManually(page: ScanPage): Promise<[ScanPage, ScanPage]> {
  const { buffer } = await blobToImageBuffer(page.originalBlob, MAX_PROCESS_DIM);
  const gutter = detectBookGutter(buffer, true);

  const left = await buildSinglePage(
    buffer,
    page.originalBlob,
    page.documentId,
    page.originalWidth,
    page.originalHeight,
    gutter.leftQuad,
    page.filter,
    'left',
    gutter.confidence,
    Boolean(page.blurWarning),
  );
  const right = await buildSinglePage(
    buffer,
    page.originalBlob,
    page.documentId,
    page.originalWidth,
    page.originalHeight,
    gutter.rightQuad,
    page.filter,
    'right',
    gutter.confidence,
    Boolean(page.blurWarning),
  );
  return [left, right];
}

export async function restoreSnapshotOnPage(page: ScanPage, targetIndex: number): Promise<ScanPage> {
  if (targetIndex < 0 || targetIndex >= page.history.length) return page;
  const snap = page.history[targetIndex];
  const updated = await applyEditsToPage(page, snap, false);
  return {
    ...updated,
    historyIndex: targetIndex,
  };
}

export async function resetPageToOriginal(page: ScanPage): Promise<ScanPage> {
  const snap = createSnapshotFromPage({
    rotation: 0,
    quad: DEFAULT_QUAD,
    curve: DEFAULT_CURVE,
    filter: 'original',
    enhance: DEFAULT_ENHANCE,
    splitHalf: 'full',
  });
  return applyEditsToPage(page, snap, true);
}
