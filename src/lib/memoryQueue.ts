/**
 * Memory-safe sequential queue (concurrency = 1) designed for 50+ page
 * documents on iOS Safari where parallel canvas/bitmap allocations crash the tab.
 */
export async function runSequential<T, R>(
  items: readonly T[],
  worker: (item: T, index: number, total: number) => Promise<R>,
  onProgress?: (completed: number, total: number) => void,
  yieldBetween = true,
): Promise<R[]> {
  const results: R[] = [];
  const total = items.length;
  for (let i = 0; i < total; i++) {
    const res = await worker(items[i], i, total);
    results.push(res);
    onProgress?.(i + 1, total);
    if (yieldBetween && i + 1 < total) {
      await yieldToMainThread();
    }
  }
  return results;
}

/** Yields control to the browser event loop so UI updates and GC can run. */
export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** Explicitly releases GPU/backing store memory held by a canvas element. */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore in non-DOM test environments
  }
}

/** Generates a lightweight collision-free identifier. */
export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
