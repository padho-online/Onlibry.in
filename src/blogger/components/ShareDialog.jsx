import React, { useEffect, useRef, useState } from 'react';
import { canonicalBlogUrl } from '../utils/blogPresentation';

export default function ShareDialog({ post, onClose }) {
  const ref = useRef(null);
  const [notice, setNotice] = useState('');
  const url = canonicalBlogUrl(post.slug);
  const title = post.title || post.meta?.title || 'Onlibry article';
  const text = post.meta?.description || post.excerpt || '';
  const e = encodeURIComponent;
  const message = [title, text, url].filter(Boolean).join('\n');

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
      onCancel={(ev) => { ev.preventDefault(); onClose(); }}
      onClick={(ev) => { if (ev.target === ref.current) onClose(); }}
    >
      <div className="flex justify-between items-center">
        <strong>Share article</strong>
        <button type="button" aria-label="Close" onClick={onClose}>✕</button>
      </div>
      <p>{title}</p>
      {text && <p className="text-sm text-gray-500">{text}</p>}
      <div className="blog-share-links">
        <a href={'https://wa.me/?text=' + e(message)} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp">WhatsApp</a>
        <a href={'https://t.me/share/url?url=' + e(url) + '&text=' + e(title + (text ? '\n' + text : ''))} target="_blank" rel="noopener noreferrer">Telegram</a>
        <a href={'https://www.facebook.com/sharer/sharer.php?u=' + e(url)} target="_blank" rel="noopener noreferrer">Facebook</a>
        <a href={'https://twitter.com/intent/tweet?url=' + e(url) + '&text=' + e(title)} target="_blank" rel="noopener noreferrer">X</a>
        <a href={'mailto:?subject=' + e(title) + '&body=' + e(message)}>Email</a>
      </div>
      <input aria-label="Article link" readOnly value={url} onFocus={(ev) => ev.target.select()} />
      <button type="button" onClick={copy}>Copy link</button>
      <p role="status">{notice}</p>
    </dialog>
  );
}
