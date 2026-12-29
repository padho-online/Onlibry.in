import React, { useEffect, useRef, useState } from 'react';
import { Share2 } from 'lucide-react';

export function canonicalCurrentAffairsUrl(slug) {
  return 'https://onlibry.in/current-affairs/article/' + encodeURIComponent(String(slug || ''));
}

export function CaxShareDialog({ title, description, url, onClose }) {
  const ref = useRef(null);
  const [notice, setNotice] = useState('');
  const e = encodeURIComponent;
  const message = [title, description, url].filter(Boolean).join('\n');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link copied');
    } catch {
      setNotice('Select the link and copy manually');
    }
  };

  return (
    <dialog
      ref={ref}
      className="blog-share-dialog"
      aria-label={`Share ${title}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === ref.current) onClose(); }}
    >
      <div className="flex justify-between items-center">
        <strong>Share article</strong>
        <button type="button" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <p>{title}</p>
      {description && <p className="text-sm text-gray-500">{description}</p>}
      <div className="blog-share-links">
        <a href={'https://wa.me/?text=' + e(message)} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp">WhatsApp</a>
        <a href={'https://t.me/share/url?url=' + e(url) + '&text=' + e(title + (description ? '\n' + description : ''))} target="_blank" rel="noopener noreferrer">Telegram</a>
        <a href={'https://www.facebook.com/sharer/sharer.php?u=' + e(url)} target="_blank" rel="noopener noreferrer">Facebook</a>
        <a href={'https://twitter.com/intent/tweet?url=' + e(url) + '&text=' + e(title)} target="_blank" rel="noopener noreferrer">X</a>
        <a href={'mailto:?subject=' + e(title) + '&body=' + e(message)}>Email</a>
      </div>
      <input aria-label="Article link" readOnly value={url} onFocus={(event) => event.target.select()} />
      <button type="button" onClick={copy}>Copy link</button>
      <p role="status">{notice}</p>
    </dialog>
  );
}

export default function CaxShare({ slug, title, description, className = '', compact = false }) {
  const [open, setOpen] = useState(false);
  const url = canonicalCurrentAffairsUrl(slug);
  const handleShare = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: description || '', url });
      } catch {
        /* user cancellation or unsupported payload never navigates */
      }
      return;
    }
    setOpen(true);
  };
  return (
    <>
      <button
        type="button"
        className={className || 'cax-share-button'}
        aria-label={`Share ${title || 'article'}`}
        title="Share article"
        onClick={handleShare}
      >
        <Share2 size={compact ? 14 : 16} aria-hidden="true" />
        {!compact && <span>Share</span>}
      </button>
      {open && <CaxShareDialog title={title} description={description} url={url} onClose={() => setOpen(false)} />}
    </>
  );
}
