export const personalAdAdapter = {
  id: 'personal',
  label: 'Personal Ads',
  isConfigured(candidate, renderOptions) {
    if (candidate?.provider !== 'personal') return false;
    const creative = candidate.creative;
    if (!creative || creative.enabled !== true || creative.type !== 'image' || !creative.imageUrl) return false;
    const provider = renderOptions?.config?.providers?.personal;
    if (provider?.enabled !== true) return false;
    return typeof document !== 'undefined';
  },
  render({ candidate, container, onProviderEvent, signal, width: renderWidth }) {
    if (!container || typeof document === 'undefined') {
      return Promise.resolve({ filled: false, reason: 'dom_unavailable' });
    }
    const creative = candidate?.creative;
    if (!creative?.imageUrl) return Promise.resolve({ filled: false, reason: 'creative_missing' });
    let settled = false;
    let image;
    let link;
    let resolveOutcome;
    const outcome = new Promise(resolve => { resolveOutcome = resolve; });
    const cleanup = () => {
      try { image?.removeEventListener('load', onLoad); } catch { /* ignore */ }
      try { image?.removeEventListener('error', onError); } catch { /* ignore */ }
      try { image?.removeEventListener('click', onClick); } catch { /* ignore */ }
      try { (link || image)?.remove(); } catch { /* ignore */ }
      signal?.removeEventListener('abort', onAbort);
    };
    const settle = result => {
      if (settled) return;
      settled = true;
      if (!result.filled) cleanup();
      resolveOutcome(result);
    };
    const onLoad = () => {
      if (!image || (!image.naturalWidth && !(image.width > 0))) settle({ filled: false, reason: 'image_empty' });
      else settle({ filled: true, cleanup });
    };
    const onError = () => settle({ filled: false, reason: 'image_error' });
    const onClick = () => {
      onProviderEvent?.('ad_click', {
        provider: 'personal',
        campaignId: candidate.campaignId || null,
        creativeId: creative.id || null,
        status: 'clicked'
      });
    };
    const onAbort = () => settle({ filled: false, reason: 'aborted' });
    signal?.addEventListener('abort', onAbort, { once: true });

    const wrapper = creative.targetUrl ? document.createElement('a') : document.createElement('div');
    link = wrapper;
    if (creative.targetUrl) {
      wrapper.href = creative.targetUrl;
      wrapper.target = '_blank';
      wrapper.rel = 'noopener noreferrer sponsored';
    }
    wrapper.setAttribute('data-amx-personal', creative.id || 'ad');
    wrapper.style.display = 'block';
    wrapper.style.width = '100%';
    wrapper.style.maxWidth = '100%';
    wrapper.style.margin = '0';
    wrapper.style.padding = '0';
    wrapper.style.border = '0';
    wrapper.style.background = 'transparent';
    wrapper.style.textAlign = 'center';

    image = document.createElement('img');
    image.src = creative.imageUrl;
    image.alt = creative.alt || creative.name || 'Sponsored';
    image.decoding = 'async';
    image.loading = 'eager';
    image.referrerPolicy = 'no-referrer-when-downgrade';
    if (creative.width > 0) image.setAttribute('width', String(creative.width));
    if (creative.height > 0) image.setAttribute('height', String(creative.height));
    const constraints = candidate?.slotConstraints || {};
    const passedWidth = Number(renderWidth);
    const maxWidthCandidates = [constraints.maxWidth, passedWidth].filter(value => Number.isFinite(value) && value > 0);
    const maxWidth = maxWidthCandidates.length ? Math.min(...maxWidthCandidates) : Infinity;
    const maxHeight = Number.isFinite(constraints.maxHeight) && constraints.maxHeight > 0
      ? constraints.maxHeight
      : Infinity;
    let targetWidth = creative.width > 0 ? creative.width : null;
    if (targetWidth && maxWidth !== Infinity) targetWidth = Math.min(targetWidth, maxWidth);
    if (targetWidth && creative.width > 0 && creative.height > 0 && maxHeight !== Infinity) {
      const ratio = creative.width / creative.height;
      if (targetWidth / ratio > maxHeight) targetWidth = maxHeight * ratio;
    }
    image.style.display = 'block';
    image.style.maxWidth = maxWidth === Infinity ? '100%' : `${Math.floor(maxWidth)}px`;
    image.style.width = targetWidth ? `${Math.max(1, Math.floor(targetWidth))}px` : 'auto';
    image.style.height = 'auto';
    image.style.margin = '0 auto';
    image.style.padding = '0';
    image.style.border = '0';
    image.style.background = 'transparent';
    image.addEventListener('load', onLoad);
    image.addEventListener('error', onError);
    image.addEventListener('click', onClick);
    wrapper.appendChild(image);
    container.replaceChildren(wrapper);

    if (image.complete) {
      queueMicrotask(() => {
        if (!settled && image?.complete) {
          if (image.naturalWidth > 0 || image.width > 0) onLoad();
          else onError();
        }
      });
    }
    if (signal?.aborted) settle({ filled: false, reason: 'aborted' });
    return outcome;
  }
};
