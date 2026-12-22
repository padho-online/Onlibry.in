function resolveCreativeImage(creative, device) {
  if (device === 'mobile' && creative?.mobileImageUrl) return creative.mobileImageUrl;
  return creative?.imageUrl || creative?.mobileImageUrl || '';
}

function backgroundStyle(creative) {
  const start = creative.bgColor || '#ffffff';
  if (creative.gradientEnd) {
    const angle = Number.isFinite(Number(creative.gradientAngle)) ? Number(creative.gradientAngle) : 135;
    return `linear-gradient(${angle}deg, ${start}, ${creative.gradientEnd})`;
  }
  return start;
}

export const personalAdAdapter = {
  id: 'personal',
  label: 'Personal Ads',
  isConfigured(candidate, renderOptions) {
    if (candidate?.provider !== 'personal') return false;
    const creative = candidate.creative;
    if (!creative || creative.enabled !== true) return false;
    if (creative.status && creative.status !== 'active') return false;
    const hasImage = Boolean(creative.imageUrl || creative.mobileImageUrl);
    const hasCardContent = creative.creativeType === 'banner_card' && Boolean(creative.headline || creative.ctaText);
    if (!hasImage && !hasCardContent) return false;
    const provider = renderOptions?.config?.providers?.personal;
    if (provider?.enabled !== true) return false;
    return typeof document !== 'undefined';
  },
  render({ candidate, container, onProviderEvent, signal, width: renderWidth }) {
    if (!container || typeof document === 'undefined') {
      return Promise.resolve({ filled: false, reason: 'dom_unavailable' });
    }
    const creative = candidate?.creative;
    const imgSrc = resolveCreativeImage(creative, candidate?.device);
    const isCard = creative?.creativeType === 'banner_card' || Boolean(creative?.headline || creative?.ctaText);
    if (!imgSrc && !isCard) return Promise.resolve({ filled: false, reason: 'creative_missing' });

    let settled = false;
    let image = null;
    let wrapper = null;
    let resolveOutcome;
    const outcome = new Promise(resolve => { resolveOutcome = resolve; });
    const cleanup = () => {
      try { image?.removeEventListener('load', onLoad); } catch { /* ignore */ }
      try { image?.removeEventListener('error', onError); } catch { /* ignore */ }
      try { wrapper?.removeEventListener('click', onClick); } catch { /* ignore */ }
      try { wrapper?.remove(); } catch { /* ignore */ }
      signal?.removeEventListener('abort', onAbort);
    };
    const settle = result => {
      if (settled) return;
      settled = true;
      if (!result.filled) cleanup();
      resolveOutcome(result);
    };
    const onLoad = () => {
      if (!image || (!image.naturalWidth && !(image.width > 0))) {
        if (isCard && (creative.headline || creative.ctaText)) {
          try { image.remove(); } catch { /* ignore */ }
          settle({ filled: true, cleanup });
        } else {
          settle({ filled: false, reason: 'image_empty' });
        }
      } else {
        settle({ filled: true, cleanup });
      }
    };
    const onError = () => {
      if (isCard && (creative.headline || creative.ctaText)) {
        try { image?.remove(); } catch { /* ignore */ }
        settle({ filled: true, cleanup });
      } else {
        settle({ filled: false, reason: 'image_error' });
      }
    };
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

    wrapper = creative.targetUrl ? document.createElement('a') : document.createElement('div');
    if (creative.targetUrl) {
      wrapper.href = creative.targetUrl;
      wrapper.target = '_blank';
      wrapper.rel = 'noopener noreferrer sponsored';
    }
    wrapper.setAttribute('data-amx-personal', creative.id || 'ad');
    wrapper.addEventListener('click', onClick);

    const constraints = candidate?.slotConstraints || {};
    const passedWidth = Number(renderWidth);
    const maxWidthCandidates = [constraints.maxWidth, passedWidth].filter(value => Number.isFinite(value) && value > 0);
    const maxWidth = maxWidthCandidates.length ? Math.min(...maxWidthCandidates) : Infinity;
    const maxHeight = Number.isFinite(constraints.maxHeight) && constraints.maxHeight > 0
      ? constraints.maxHeight
      : Infinity;

    if (!isCard && imgSrc) {
      wrapper.style.display = 'block';
      wrapper.style.width = '100%';
      wrapper.style.maxWidth = '100%';
      wrapper.style.margin = '0';
      wrapper.style.padding = '0';
      wrapper.style.border = '0';
      wrapper.style.background = 'transparent';
      wrapper.style.textAlign = 'center';

      image = document.createElement('img');
      image.src = imgSrc;
      image.alt = creative.alt || creative.name || 'Sponsored';
      image.decoding = 'async';
      image.loading = 'eager';
      image.referrerPolicy = 'no-referrer-when-downgrade';
      if (creative.width > 0) image.setAttribute('width', String(creative.width));
      if (creative.height > 0) image.setAttribute('height', String(creative.height));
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
      wrapper.appendChild(image);
      container.replaceChildren(wrapper);
    } else {
      const variant = creative.layoutVariant || 'card';
      const radius = Number.isFinite(Number(creative.borderRadius)) ? Number(creative.borderRadius) : 12;
      const borderWidth = Number.isFinite(Number(creative.borderWidth)) ? Number(creative.borderWidth) : 1;
      const cardMaxWidth = creative.width > 0
        ? (maxWidth !== Infinity ? Math.min(creative.width, maxWidth) : creative.width)
        : (maxWidth !== Infinity ? maxWidth : 728);
      wrapper.style.position = 'relative';
      wrapper.style.display = variant === 'split' ? 'grid' : 'flex';
      if (variant === 'split') {
        wrapper.style.gridTemplateColumns = imgSrc ? 'minmax(110px, 38%) 1fr' : '1fr';
        wrapper.style.alignItems = 'center';
      } else {
        wrapper.style.flexDirection = variant === 'compact' ? 'row' : 'column';
        wrapper.style.alignItems = variant === 'compact' ? 'center' : (creative.contentPosition === 'center' ? 'center' : creative.contentPosition === 'right' ? 'flex-end' : 'flex-start');
        wrapper.style.justifyContent = variant === 'compact' ? 'space-between' : 'center';
      }
      wrapper.style.gap = '12px';
      wrapper.style.width = '100%';
      wrapper.style.maxWidth = `${Math.max(200, Math.floor(cardMaxWidth))}px`;
      if (creative.height > 0 && maxHeight !== Infinity) {
        wrapper.style.maxHeight = `${Math.floor(Math.min(creative.height, maxHeight))}px`;
      } else if (creative.height > 0) {
        wrapper.style.minHeight = `${Math.floor(creative.height)}px`;
      }
      wrapper.style.margin = '0 auto';
      wrapper.style.padding = variant === 'compact' ? '12px 16px' : '16px';
      wrapper.style.borderRadius = `${radius}px`;
      wrapper.style.border = borderWidth > 0 ? `${borderWidth}px solid ${creative.borderColor || '#e5e7eb'}` : '0';
      wrapper.style.background = backgroundStyle(creative);
      wrapper.style.color = creative.textColor || '#111827';
      wrapper.style.fontFamily = creative.fontFamily || 'inherit';
      wrapper.style.textDecoration = 'none';
      wrapper.style.overflow = 'hidden';
      wrapper.style.boxSizing = 'border-box';
      wrapper.style.textAlign = creative.textAlign || 'left';

      if (imgSrc) {
        image = document.createElement('img');
        image.src = imgSrc;
        image.alt = creative.alt || creative.headline || creative.name || 'Sponsored';
        image.decoding = 'async';
        image.loading = 'eager';
        image.referrerPolicy = 'no-referrer-when-downgrade';
        image.style.objectFit = creative.imageFit || 'cover';
        image.style.objectPosition = `${creative.focalX ?? 50}% ${creative.focalY ?? 50}%`;
        if (variant === 'overlay') {
          image.style.position = 'absolute';
          image.style.inset = '0';
          image.style.width = '100%';
          image.style.height = '100%';
          image.style.zIndex = '0';
        } else if (variant === 'compact') {
          image.style.width = '64px';
          image.style.height = '64px';
          image.style.borderRadius = `${Math.max(4, Math.min(12, radius))}px`;
          image.style.flexShrink = '0';
        } else {
          image.style.width = '100%';
          image.style.maxHeight = variant === 'split' ? '180px' : '220px';
          image.style.borderRadius = `${Math.max(4, Math.min(12, radius))}px`;
        }
        image.addEventListener('load', onLoad);
        image.addEventListener('error', onError);
        wrapper.appendChild(image);
      }

      if (variant === 'overlay' && Number(creative.overlayOpacity) > 0) {
        const overlay = document.createElement('div');
        overlay.style.position = 'absolute';
        overlay.style.inset = '0';
        overlay.style.background = `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, Number(creative.overlayOpacity) / 100))})`;
        overlay.style.zIndex = '1';
        wrapper.appendChild(overlay);
      }

      const body = document.createElement('div');
      body.style.position = 'relative';
      body.style.zIndex = '2';
      body.style.display = 'flex';
      body.style.flexDirection = 'column';
      body.style.gap = '6px';
      body.style.flex = '1';
      body.style.minWidth = '0';
      body.style.alignItems = creative.textAlign === 'center' ? 'center' : creative.textAlign === 'right' ? 'flex-end' : 'flex-start';

      const tag = document.createElement('span');
      tag.textContent = 'Sponsored';
      tag.style.fontSize = '10px';
      tag.style.fontWeight = '700';
      tag.style.textTransform = 'uppercase';
      tag.style.letterSpacing = '0.06em';
      tag.style.opacity = '0.72';
      body.appendChild(tag);

      if (creative.headline) {
        const heading = document.createElement('div');
        heading.textContent = creative.headline;
        heading.style.fontSize = variant === 'compact' ? '14px' : '16px';
        heading.style.fontWeight = '700';
        heading.style.lineHeight = '1.25';
        body.appendChild(heading);
      }
      if (creative.description && variant !== 'compact') {
        const desc = document.createElement('div');
        desc.textContent = creative.description;
        desc.style.fontSize = '13px';
        desc.style.lineHeight = '1.4';
        desc.style.opacity = '0.88';
        body.appendChild(desc);
      }
      if (creative.ctaText) {
        const cta = document.createElement('span');
        cta.textContent = creative.ctaText;
        cta.style.display = 'inline-block';
        cta.style.marginTop = '4px';
        cta.style.padding = '7px 14px';
        cta.style.borderRadius = '8px';
        cta.style.fontSize = '12px';
        cta.style.fontWeight = '700';
        cta.style.background = creative.ctaBgColor || '#16a34a';
        cta.style.color = creative.ctaTextColor || '#ffffff';
        body.appendChild(cta);
      }
      wrapper.appendChild(body);
      container.replaceChildren(wrapper);
      if (!imgSrc) {
        queueMicrotask(() => settle({ filled: true, cleanup }));
      }
    }

    if (image?.complete) {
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
