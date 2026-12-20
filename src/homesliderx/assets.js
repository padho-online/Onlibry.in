import { useEffect, useState } from 'react';
import { mediaUrl } from '../booksenginex/MediaLibrary';

export function useAssetSources(user, ids) {
  const [sources, setSources] = useState({});
  useEffect(() => {
    if (!ids || !user) return;
    const controller = new AbortController();
    const created = {};
    async function load() {
      const token = await user.getIdToken();
      const jobs = ids.split(',').map(async id => {
        const response = await fetch(mediaUrl(id), { signal: controller.signal, headers: { Authorization: 'Bearer ' + token } });
        if (!response.ok) return;
        const blob = await response.blob();
        if (!controller.signal.aborted) created[id] = URL.createObjectURL(blob);
      });
      await Promise.allSettled(jobs);
      if (!controller.signal.aborted) setSources(created);
    }
    load().catch(() => {});
    return () => {
      controller.abort();
      Object.values(created).forEach(URL.revokeObjectURL);
    };
  }, [user, ids]);
  return ids ? sources : {};
}
