import { useEffect, useState } from 'react';

interface BlobImageProps {
  blob: Blob | null | undefined;
  alt: string;
  className?: string;
  draggable?: boolean;
}

/**
 * Safely renders a Blob from IndexedDB and revokes the ObjectURL on unmount/change
 * to prevent memory leaks on iOS Safari with 50+ pages.
 */
export function BlobImage({ blob, alt, className, draggable = false }: BlobImageProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const nextUrl = URL.createObjectURL(blob);
    setUrl(nextUrl);
    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [blob]);

  if (!url) {
    return <div className={`blob-placeholder ${className ?? ''}`} aria-label={alt} />;
  }

  return <img src={url} alt={alt} className={className} draggable={draggable} loading="lazy" />;
}
