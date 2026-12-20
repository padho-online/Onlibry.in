import React, { useEffect, useState } from 'react';
import { requestBooks } from './client';

export function mediaUrl(asset, slug, version) {
  return '/api/books?' + new URLSearchParams({ action: slug ? 'media-public' : 'media-admin',
    asset, ...(slug ? { slug, ...(version ? { version } : {}) } : {}) });
}

export function useMediaSource(asset, slug, user, version) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!asset || !user) return;
    const controller = new AbortController();
    let objectUrl;
    async function load() {
      const token = await user.getIdToken();
      const response = await fetch(mediaUrl(asset, slug, version), {
        signal: controller.signal, headers: { Authorization: 'Bearer ' + token },
      });
      if (!response.ok) throw new Error('Image unavailable');
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setResult({ asset, slug, user, version, url: objectUrl });
    }
    load().catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [asset, slug, user, version]);
  if (!asset) return '';
  if (!user) return slug ? mediaUrl(asset, slug, version) : '';
  return result?.asset === asset && result.slug === slug && result.user === user && result.version === version ? result.url : '';
}

function MediaThumbnail({ asset, user }) {
  const src = useMediaSource(asset.id, null, user);
  return src ? <img src={src} alt={asset.name} loading="lazy" /> : null;
}

export default function MediaLibrary({ user, select, allowRetire = true }) {
  const [filters, setFilters] = useState({ q: '', mime: '' });
  const [query, setQuery] = useState(filters);
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, update] = useState(0);
  const [after, setAfter] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    requestBooks('media-list', { params: { ...query, after }, signal: controller.signal, user })
      .then(result => { if (!controller.signal.aborted) setPage(result); })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [query, user, refresh, after]);
  async function upload(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const endpoint = '/api/books?' + new URLSearchParams({ action: 'media-upload', name: file.name });
      const response = await fetch(endpoint, { method: 'POST', body: file,
        headers: { Authorization: 'Bearer ' + await user.getIdToken() } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Upload failed');
      if (select) select(data.asset);
      setAfter('');
      update(value => value + 1);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  async function retire(asset) {
    if (!window.confirm('Retire this unused image from the library?')) return;
    setBusy(true);
    setError('');
    try {
      await requestBooks('media-retire', { user, params: { asset: asset.id }, body: {} });
      update(value => value + 1);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <section aria-label="Books media library">
    <div className="books-toolbar">
      <div className="books-toolbar-group">
        <label>Upload PNG, JPEG, WebP or SVG <input disabled={busy} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={event => { upload(event.target.files[0]); event.target.value = ''; }} /></label>
      </div>
    </div>
    <div className="books-toolbar">
      <div className="books-toolbar-group">
        <label>Image name starts with <input value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} /></label>
        <label>Format <select value={filters.mime} onChange={event => setFilters({ ...filters, mime: event.target.value })}>
          <option value="">All formats</option><option value="image/png">PNG</option><option value="image/jpeg">JPEG</option>
          <option value="image/webp">WebP</option><option value="image/svg+xml">SVG</option>
        </select></label>
      </div>
      <div className="books-toolbar-group">
        <button type="button" onClick={() => { setAfter(''); setError(''); setQuery({ ...filters }); }}>Search media</button>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="books-media-grid">{page?.assets.map(asset => <article className="books-media-card" key={asset.id}>
      <MediaThumbnail asset={asset} user={user} />
      <p>{asset.name}</p>
      <div className="books-actions">
        {select && <button type="button" onClick={() => select(asset)}>Use image</button>}
        {allowRetire && <button type="button" disabled={busy} onClick={() => retire(asset)}>Retire image</button>}
      </div>
    </article>)}</div>
    {page?.next && <div className="books-actions"><button type="button" onClick={() => setAfter(page.next)}>Next media page</button></div>}
    {after && <div className="books-actions"><button type="button" onClick={() => setAfter('')}>First media page</button></div>}
  </section>;
}
