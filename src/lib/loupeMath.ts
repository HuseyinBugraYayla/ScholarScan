export interface LoupeTransform {
  bgWidth: number;
  bgHeight: number;
  /** CSS background-position X in pixels so image point (nx, ny) hits exact loupe center */
  bgPosX: number;
  /** CSS background-position Y in pixels so image point (nx, ny) hits exact loupe center */
  bgPosY: number;
  /** Screen X (left) for the loupe circle without hiding the finger */
  screenLeft: number;
  /** Screen Y (top) for the loupe circle without hiding the finger */
  screenTop: number;
}

/**
 * Exact pixel-space transform for a circular corner-crop magnifier (loupe).
 * Unlike CSS percentage background-position (which aligns nx*100% with the box edge
 * and causes massive drift near corners!), this mathematically guarantees that normalized
 * image coordinate (nx, ny) sits at EXACTLY (loupeSize/2, loupeSize/2).
 */
export function computeLoupeTransform(
  nx: number,
  ny: number,
  imgWidth: number,
  imgHeight: number,
  loupeSize = 116,
  zoom = 3.0,
  clientX = 0,
  clientY = 0,
  viewportW = 1000,
  viewportH = 1000,
): LoupeTransform {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const bgWidth = safeW * zoom;
  const bgHeight = safeH * zoom;

  const half = loupeSize * 0.5;
  const bgPosX = half - nx * bgWidth;
  const bgPosY = half - ny * bgHeight;

  // Position loupe comfortably above the finger/cursor; flip below if near top edge
  const offsetAbove = loupeSize + 34;
  let screenTop = clientY - offsetAbove;
  if (screenTop < 12) {
    screenTop = Math.min(viewportH - loupeSize - 12, clientY + 38);
  }
  const screenLeft = Math.min(
    Math.max(10, viewportW - loupeSize - 10),
    Math.max(10, clientX - half),
  );

  return {
    bgWidth,
    bgHeight,
    bgPosX,
    bgPosY,
    screenLeft,
    screenTop,
  };
}
