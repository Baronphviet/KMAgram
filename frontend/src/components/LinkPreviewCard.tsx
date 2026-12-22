import { ExternalLink, Globe, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { LinkPreview } from '../types';
import { openExternalLink } from '../utils/urls';

const previewCache = new Map<string, LinkPreview | null>();

export function LinkPreviewCard({ url, compact = false }: { url: string; compact?: boolean }) {
  const [preview, setPreview] = useState<LinkPreview | null | undefined>(() =>
    previewCache.has(url) ? previewCache.get(url) : undefined,
  );

  useEffect(() => {
    if (!url) return;
    if (previewCache.has(url)) {
      setPreview(previewCache.get(url));
      return;
    }
    let active = true;
    api<LinkPreview>(`/links/preview?url=${encodeURIComponent(url)}`)
      .then((data) => {
        previewCache.set(url, data);
        if (active) setPreview(data);
      })
      .catch(() => {
        previewCache.set(url, null);
        if (active) setPreview(null);
      });
    return () => {
      active = false;
    };
  }, [url]);

  if (!preview) return null;

  return (
    <button
      type="button"
      className={`link-preview-card ${compact ? 'compact' : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        openExternalLink(preview.url);
      }}
      title={preview.url}
    >
      {preview.image && !compact && (
        <div className="link-preview-media">
          <img
            src={preview.image}
            alt={preview.title || preview.domain}
            loading="lazy"
            onError={(e) => {
              (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
            }}
          />
        </div>
      )}
      <div className="link-preview-body">
        <div className="link-preview-domain">
          {preview.is_accessible ? <Globe size={12} /> : <Lock size={12} />}
          <span>{preview.site_name || preview.domain}</span>
          <ExternalLink size={12} className="link-preview-ext" />
        </div>
        <b className="link-preview-title">{preview.title || preview.domain}</b>
        {preview.description && (
          <p className="link-preview-desc">{preview.description}</p>
        )}
      </div>
    </button>
  );
}
