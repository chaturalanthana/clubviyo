import { useEffect, useState } from 'react';
import { apiBlob } from '../api.js';

export function PlayerPhoto({
  playerId,
  hasPhoto,
  alt,
  className,
}: {
  playerId: string;
  hasPhoto?: boolean;
  alt: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!hasPhoto) {
      setSrc(null);
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    void apiBlob(`/v1/players/${playerId}/photo`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [playerId, hasPhoto]);

  if (!src) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full bg-[var(--color-bg)] text-[10px] font-semibold text-[var(--color-muted)] ${className ?? 'h-9 w-9'}`}
        aria-hidden
      >
        {alt.slice(0, 1).toUpperCase()}
      </span>
    );
  }

  return <img src={src} alt={alt} className={`rounded-full object-cover ${className ?? 'h-9 w-9'}`} />;
}
