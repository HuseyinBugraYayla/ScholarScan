import type { CurveConfig, EnhanceParams, FilterMode, Quad, RotationDeg } from '../types/models.ts';
import type { ImageBuffer } from './types.ts';
import { estimateRectifiedSize, rotateBuffer, warpPerspective } from './perspective.ts';
import { compensateSpineShadow, dewarpCurvedPage } from './dewarp.ts';
import { removeVisibleFingers } from './fingerRemoval.ts';
import { enhanceDocumentImage } from './enhance.ts';

export interface ProcessPipelineOptions {
  quad: Quad;
  curve: CurveConfig;
  rotation: RotationDeg;
  filter: FilterMode;
  enhance: EnhanceParams;
  maxDimension?: number;
}

export interface ProcessPipelineResult {
  buffer: ImageBuffer;
  fingersRemoved: number;
}

/**
 * Pure deterministic CV pipeline with vFlat-style processing order:
 * 1. Planar homography perspective correction OR curved-mesh dewarping
 * 2. Clockwise 90-degree rotation steps
 * 3. Optional visible finger removal (on raw RGB before binarization!)
 * 4. Optional curved book spine shadow compensation
 * 5. Illumination normalization (shadow removal) + academic enhancement (pencil-protected)
 */
export function processImageBufferWithMeta(
  src: ImageBuffer,
  opts: ProcessPipelineOptions,
): ProcessPipelineResult {
  const targetSize = estimateRectifiedSize(opts.quad, src.width, src.height, opts.maxDimension);

  const hasCurve =
    opts.curve.enabled &&
    (Math.abs(opts.curve.topBow) > 0.002 ||
      Math.abs(opts.curve.bottomBow) > 0.002 ||
      opts.curve.spineStretch > 0.005);

  const geometric = hasCurve
    ? dewarpCurvedPage(src, opts.quad, opts.curve, targetSize.width, targetSize.height)
    : warpPerspective(src, opts.quad, targetSize.width, targetSize.height);

  let working = opts.rotation !== 0 ? rotateBuffer(geometric, opts.rotation) : geometric;
  let fingersRemoved = 0;

  // Step 3: Remove boundary-touching fingers on RGB BEFORE B&W/grayscale conversion
  if (opts.enhance.removeFingers) {
    const cleaned = removeVisibleFingers(working);
    working = cleaned.buffer;
    fingersRemoved = cleaned.fingersRemoved;
  }

  // Step 4: vFlat spine shadow balance on curved book spreads
  if (opts.curve.enabled && opts.curve.spineSide !== 'none') {
    working = compensateSpineShadow(working, opts.curve.spineSide, 0.8);
  }

  // Step 5: Academic shadow removal & pencil-protected enhancement
  return {
    buffer: enhanceDocumentImage(working, opts.filter, opts.enhance),
    fingersRemoved,
  };
}

export function processImageBuffer(src: ImageBuffer, opts: ProcessPipelineOptions): ImageBuffer {
  return processImageBufferWithMeta(src, opts).buffer;
}
