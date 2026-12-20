import { useEffect, useRef, useState } from 'react';
import { mediaUrl } from '../booksenginex/MediaLibrary';

export function useAssetSources(user, ids) {
  const assets = useRef(new Map());
  const [result, setResult] = useState({ user, urls: {} });
  useEffect(() => {
    const entries = assets.current;
    return () => {
      for (const entry of entries.values()) {
        entry.controller.abort();
        if (entry.url) URL.revokeObjectURL(entry.url);
      }
      entries.clear();
    };
  }, [user]);
  useEffect(() => {
    const entries = assets.current;
    const wanted = new Set(ids ? ids.split(',') : []);
    for (const [id, entry] of entries) {
      if (wanted.has(id)) continue;
      entry.controller.abort();
      if (entry.url) URL.revokeObjectURL(entry.url);
      entries.delete(id);
    }
    if (!ids || !user) return;
    function publishSources() {
      setResult({ user, urls: Object.fromEntries([...entries].filter(([, entry]) => entry.url)
        .map(([id, entry]) => [id, entry.url])) });
    }
    for (const id of wanted) {
      if (entries.has(id)) continue;
      const controller = new AbortController();
      const entry = { controller, url: '' };
      entries.set(id, entry);
      async function load() {
        const token = await user.getIdToken();
        const response = await fetch(mediaUrl(id), { signal: controller.signal, headers: { Authorization: 'Bearer ' + token } });
        if (!response.ok) throw new Error('Image unavailable');
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        entry.url = URL.createObjectURL(blob);
        publishSources();
      }
      load().catch(() => {
        if (entries.get(id) === entry) entries.delete(id);
      });
    }
  }, [user, ids]);
  return ids && result.user === user ? result.urls : {};
}
