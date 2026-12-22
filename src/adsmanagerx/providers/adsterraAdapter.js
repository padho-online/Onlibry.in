import {
  adsterraUnitScriptHost,
  isAdsterraUnitDeliverable,
  ADSTERRA_SUPPORTED_KINDS
} from './adsterraRegistry.js';
import {
  claimAdsterraUnit,
  createAdsterraScriptElement,
  releaseAdsterraUnit
} from './adsterraLoader.js';

function hostMatches(hostname, domain) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const approved = String(domain || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!host || !approved) return false;
  const normalizedHost = host.replace(/^www\./, '');
  return normalizedHost === approved || host === approved;
}

function scriptHostAllowed(unit, provider) {
  const allowlist = Array.isArray(provider?.allowedScriptHosts)
    ? provider.allowedScriptHosts.map(host => String(host).toLowerCase())
    : [];
  if (!allowlist.length) return true;
  return allowlist.includes(adsterraUnitScriptHost(unit));
}

function observeFill(root, test, { onFilled }) {
  let stopped = false;
  let observer = null;
  let interval = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try { observer?.disconnect(); } catch { /* ignore */ }
    if (interval) clearInterval(interval);
  };
  const check = () => {
    if (stopped) return;
    try {
      if (test()) {
        stop();
        onFilled();
      }
    } catch { /* keep polling */ }
  };
  if (typeof MutationObserver === 'function') {
    observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'height', 'width'] });
  }
  interval = setInterval(check, 250);
  check();
  return stop;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function scriptAttributeString(unit) {
  const attributes = unit?.scriptConfig?.attributes || {};
  return Object.entries(attributes).map(([name, value]) => {
    if (name === 'async') return value === true ? ' async' : '';
    if (!/^[A-Za-z0-9_-]+$/.test(name)) return '';
    return ` ${name}="${escapeHtml(value)}"`;
  }).join('');
}

function bannerFrameHtml(unit) {
  const at = unit.scriptConfig?.atOptions || {};
  const options = JSON.stringify({
    key: at.key || unit.key,
    format: 'iframe',
    height: at.height || unit.height,
    width: at.width || unit.width,
    params: at.params || {}
  }).replace(/</g, '\\u003c');
  const sizeStyle = `html,body{margin:0;padding:0;overflow:hidden;background:transparent;width:${Number(unit.width)}px;height:${Number(unit.height)}px}`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${sizeStyle}</style></head><body>`
    + `<script type="text/javascript">atOptions = ${options};</script>`
    + `<script type="text/javascript"${scriptAttributeString(unit)} src="${escapeHtml(unit.scriptUrl)}"></script>`
    + '</body></html>';
}

function availableContainerWidth(container, renderWidth) {
  const passed = Number(renderWidth);
  if (Number.isFinite(passed) && passed > 0) return Math.floor(passed);
  const parent = container?.parentElement;
  const measured = Number(parent?.clientWidth || container?.clientWidth);
  return Number.isFinite(measured) && measured > 0 ? Math.floor(measured) : 0;
}

export const adsterraAdapter = {
  id: 'adsterra',
  label: 'Adsterra',
  isConfigured(candidate, renderOptions) {
    if (candidate?.provider !== 'adsterra') return false;
    const config = renderOptions?.config;
    const provider = config?.providers?.adsterra;
    if (provider?.enabled !== true) return false;
    const unit = candidate.unit || provider.units?.[candidate.unitId];
    if (!unit || !ADSTERRA_SUPPORTED_KINDS.includes(unit.kind)) return false;
    if (!isAdsterraUnitDeliverable(unit)) return false;
    if (!scriptHostAllowed(unit, provider)) return false;
    if (typeof document === 'undefined' || typeof window === 'undefined') return false;
    if (config.previewMode === true) return true;
    if (!provider.domain) return false;
    return hostMatches(window.location?.hostname, provider.domain);
  },
  render({ candidate, container, config, signal, width: renderWidth }) {
    if (!container || typeof document === 'undefined' || typeof window === 'undefined') {
      return Promise.resolve({ filled: false, reason: 'dom_unavailable' });
    }
    const provider = config.providers.adsterra;
    const unit = candidate.unit || provider.units?.[candidate.unitId];
    if (!unit || !ADSTERRA_SUPPORTED_KINDS.includes(unit.kind)) {
      return Promise.resolve({ filled: false, reason: 'unit_missing' });
    }
    if (!isAdsterraUnitDeliverable(unit)) {
      return Promise.resolve({ filled: false, reason: 'unit_unverified' });
    }
    if (!scriptHostAllowed(unit, provider)) {
      return Promise.resolve({ filled: false, reason: 'script_host_not_allowed' });
    }
    if (config.previewMode !== true) {
      if (!provider.domain || !hostMatches(window.location?.hostname, provider.domain)) {
        return Promise.resolve({ filled: false, reason: 'domain_not_approved' });
      }
    }
    const availableWidth = availableContainerWidth(container, renderWidth);
    if (unit.kind === 'iframe' && availableWidth > 0 && unit.width > availableWidth) {
      return Promise.resolve({ filled: false, reason: 'width_overflow' });
    }
    const leaseKey = candidate.unitId || unit.id || unit.key || unit.containerId;
    if (!claimAdsterraUnit(leaseKey, { allowMultiple: unit.allowMultiple === true })) {
      return Promise.resolve({ filled: false, reason: 'unit_in_use' });
    }
    let leaseReleased = false;
    const releaseLease = () => {
      if (leaseReleased) return;
      leaseReleased = true;
      releaseAdsterraUnit(leaseKey);
    };

    const cleanups = [];
    let stopObserving = () => {};
    let removeAbortListener = () => {};
    const cleanup = () => {
      stopObserving();
      removeAbortListener();
      for (const fn of cleanups.reverse()) {
        try { fn(); } catch { /* ignore */ }
      }
      cleanups.length = 0;
      releaseLease();
    };

    const root = document.createElement('div');
    root.style.width = '100%';
    root.style.display = 'flex';
    root.style.justifyContent = 'center';
    root.style.overflow = 'hidden';
    if (unit.kind === 'iframe') {
      const frame = document.createElement('iframe');
      frame.setAttribute('data-amx-banner', candidate.unitId || unit.id || 'adsterra');
      frame.setAttribute('scrolling', 'no');
      frame.setAttribute('frameborder', '0');
      frame.setAttribute('title', 'Advertisement');
      frame.width = String(unit.width);
      frame.height = String(unit.height);
      frame.style.display = 'block';
      frame.style.border = '0';
      frame.style.flex = '0 0 auto';
      frame.style.width = unit.width + 'px';
      frame.style.height = unit.height + 'px';
      frame.srcdoc = bannerFrameHtml(unit);
      root.appendChild(frame);
      container.replaceChildren(root);
      cleanups.push(() => { try { root.remove(); } catch { /* ignore */ } });
    } else if (unit.kind === 'native') {
      const containerElement = document.createElement('div');
      containerElement.id = unit.containerId;
      if (document.getElementById(unit.containerId)) {
        releaseLease();
        return Promise.resolve({ filled: false, reason: 'duplicate_container' });
      }
      containerElement.style.width = '100%';
      root.appendChild(containerElement);
      const script = createAdsterraScriptElement(unit, candidate.unitId || unit.id, document);
      script.async = true;
      root.appendChild(script);
      container.replaceChildren(root);
      cleanups.push(() => {
        try { script.remove(); } catch { /* ignore */ }
        try { root.remove(); } catch { /* ignore */ }
      });
    } else {
      releaseLease();
      return Promise.resolve({ filled: false, reason: 'unsupported_unit' });
    }

    let resolveOutcome;
    const outcome = new Promise(resolve => { resolveOutcome = resolve; });
    let settled = false;
    const settle = result => {
      if (settled) return;
      settled = true;
      if (!result.filled) cleanup();
      resolveOutcome(result);
    };
    const onAbort = () => settle({ filled: false, reason: 'aborted' });
    signal?.addEventListener('abort', onAbort, { once: true });
    removeAbortListener = () => signal?.removeEventListener('abort', onAbort);

    stopObserving = observeFill(root, () => {
      if (unit.kind === 'iframe') {
        const frame = root.querySelector('iframe[data-amx-banner]');
        if (!frame) return false;
        const doc = frame.contentDocument;
        if (doc?.body) {
          for (const element of doc.body.querySelectorAll('iframe, ins, img, a, div, span')) {
            const rect = element.getBoundingClientRect?.();
            if (element.tagName === 'IFRAME' || (rect && (rect.width > 1 || rect.height > 1))) return true;
          }
        }
        return false;
      }
      const host = root.querySelector('#' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(unit.containerId) : unit.containerId));
      if (!host) return false;
      const frame = host.querySelector('iframe');
      if (frame) {
        const rect = frame.getBoundingClientRect?.();
        if (!rect || rect.width > 1 || rect.height > 1) return true;
      }
      return host.children.length > 0 && (host.getBoundingClientRect?.().height || 0) > 1;
    }, {
      onFilled: () => settle({
        filled: true,
        cleanup
      })
    });

    if (signal?.aborted) settle({ filled: false, reason: 'aborted' });
    return outcome;
  }
};

export { hostMatches as adsterraHostMatches };
