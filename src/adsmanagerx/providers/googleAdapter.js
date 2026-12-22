import { canRequestDisplayAd, requestDisplayAd } from '../services/gptService.js';

function nextId() {
  return 'amx-gpt-' + Math.random().toString(36).slice(2, 10);
}

export const googleAdapter = {
  id: 'google',
  label: 'Google Ad Manager (legacy GPT)',
  isConfigured(candidate, renderOptions) {
    if (candidate?.provider !== 'google') return false;
    const config = renderOptions?.config;
    if (config?.providers?.google?.enabled !== true) return false;
    if (!canRequestDisplayAd({ placement: candidate.placement, width: renderOptions.width })) return false;
    return typeof document !== 'undefined' && typeof window !== 'undefined';
  },
  render({ candidate, container, config, width, signal, timeoutMs }) {
    if (!container || typeof document === 'undefined') {
      return Promise.resolve({ filled: false, reason: 'dom_unavailable' });
    }
    const elementId = nextId();
    const mount = document.createElement('div');
    mount.id = elementId;
    mount.style.display = 'flex';
    mount.style.justifyContent = 'center';
    container.replaceChildren(mount);
    const lifecycleConfig = {
      ...config,
      enabled: true,
      placements: { ...(config.placements || {}), [candidate.placement]: true }
    };
    const lifecycleAccess = { loading: false };
    const effectiveWidth = Number(width) > 0
      ? Number(width)
      : (container.parentElement?.clientWidth || container.clientWidth || 0);
    let cleanup = () => {};
    const promise = new Promise(resolve => {
      let settled = false;
      const finish = outcome => {
        if (settled) return;
        settled = true;
        if (!outcome.filled) {
          try { cleanup(); } catch { /* ignore */ }
        }
        resolve(outcome);
      };
      const onAbort = () => finish({ filled: false, reason: 'aborted' });
      signal?.addEventListener('abort', onAbort, { once: true });
      cleanup = requestDisplayAd({
        id: elementId,
        placement: candidate.placement,
        config: lifecycleConfig,
        access: lifecycleAccess,
        width: effectiveWidth,
        networkCode: config?.providers?.google?.networkCode,
        timeoutMs: timeoutMs || config?.settings?.providerTimeoutMs || 8000,
        onState(state) {
          if (state === 'filled') finish({ filled: true, cleanup: () => { cleanup(); signal?.removeEventListener('abort', onAbort); } });
          else if (state === 'empty') finish({ filled: false, reason: 'empty' });
        }
      });
      if (settled) {
        try { cleanup(); } catch { /* ignore */ }
      }
      if (signal?.aborted) finish({ filled: false, reason: 'aborted' });
    });
    return promise;
  }
};
