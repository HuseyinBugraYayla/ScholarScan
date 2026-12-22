/**
 * Triggers native iPhone/Windows Share sheet (Save to Files, AirDrop, etc.) when supported,
 * falling back cleanly to browser file download.
 */
export async function shareOrDownloadBlob(
  blob: Blob,
  fileName: string,
  preferShare = true,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: fileName,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to standard download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  return 'downloaded';
}

export function canUseNativeFileShare(mimeType = 'application/pdf'): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const testFile = new File(['ok'], 'test.pdf', { type: mimeType });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
}
