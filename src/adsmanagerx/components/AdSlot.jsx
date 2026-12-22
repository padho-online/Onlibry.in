import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useAdsConfig } from '../context/AdsContext.jsx';
import { useHomepageAdAccess } from '../hooks/useHomepageAdAccess.js';
import { normalizeConfig } from '../config.js';
import { evaluateEligibility } from '../core/eligibilityEngine.js';
import { resolveSlotContext } from '../core/deviceResolver.js';
import { createSlotLifecycle, getSharedFrequencyEngine } from '../core/providerRegistry.js';
import { ensureAdProviders, providerFor } from '../providers/index.js';
import { sendToLoggerX } from '../../services/loggerService';

function initialViewport() {
  if (typeof window === 'undefined') return { width: 1440, height: 900 };
  return {
    width: Math.max(0, Math.floor(Number(window.innerWidth) || 0)),
    height: Math.max(0, Math.floor(Number(window.innerHeight) || 0))
  };
}

function measureAvailableWidth(node) {
  let element = node?.parentElement || null;
  while (element && element.clientWidth <= 0) element = element.parentElement;
  if (element && element.clientWidth > 0) return Math.floor(element.clientWidth);
  if (typeof window !== 'undefined' && Number.isFinite(window.innerWidth)) return Math.floor(window.innerWidth);
  return 0;
}

function slotConfigSignature(config, placement) {
  return JSON.stringify({
    enabled: config.enabled,
    killSwitch: config.killSwitch,
    previewMode: config.previewMode,
    deviceProfiles: config.deviceProfiles,
    placement: config.unifiedPlacements?.[placement] || null,
    providers: config.providers,
    creatives: config.creatives,
    campaigns: config.campaigns,
    settings: config.settings
  });
}

export default function AdSlot({
  placement,
  config,
  access,
  blocked = false,
  onStateChange,
  className
}) {
  const contextConfig = useAdsConfig();
  const auth = useAuth();
  const location = useLocation();
  const baseConfig = config || contextConfig;
  const resolvedConfig = useMemo(() => normalizeConfig(baseConfig), [baseConfig]);
  const fallbackEnabled = !access && resolvedConfig.enabled === true;
  const fallbackAccess = useHomepageAdAccess({
    user: auth?.user,
    loading: auth?.loading,
    isSubscribed: auth?.isSubscribed,
    enabled: fallbackEnabled
  });
  const effectiveAccess = access || fallbackAccess;
  const id = 'amx-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const wrapperRef = useRef(null);
  const containerRef = useRef(null);
  const [collapsedKey, setCollapsedKey] = useState(null);
  const [renderState, setRenderState] = useState('loading');
  const [viewport, setViewport] = useState(initialViewport);
  const [availableWidth, setAvailableWidth] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const update = () => {
      const next = initialViewport();
      setViewport(previous => (previous.width === next.width && previous.height === next.height ? previous : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener?.('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener?.('resize', update);
    };
  }, []);

  const pathname = location?.pathname || (typeof window !== 'undefined' ? window.location.pathname : '/');
  const search = location?.search || (typeof window !== 'undefined' ? window.location.search : '');
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const slotContext = useMemo(
    () => resolveSlotContext({ width: viewport.width, height: viewport.height, pathname, search, config: resolvedConfig }),
    [viewport.width, viewport.height, pathname, search, resolvedConfig]
  );

  const loadingFlag = effectiveAccess?.loading !== false;
  const isSubscribedFlag = effectiveAccess?.isSubscribed === true;
  const rawPlanIds = effectiveAccess?.activePlanIds;
  const activePlanIds = useMemo(
    () => (Array.isArray(rawPlanIds) ? rawPlanIds : []),
    [rawPlanIds]
  );
  const isPaidFlag = effectiveAccess?.isPaid === true;
  const isPurchasedFlag = effectiveAccess?.isPurchased === true;
  const isPreviewFlag = effectiveAccess?.isPreview === true;
  const isExamActiveFlag = effectiveAccess?.isExamActive === true;
  const blockedFlag = blocked === true;
  const context = useMemo(() => ({
    loading: loadingFlag,
    isSubscribed: isSubscribedFlag,
    activePlanIds,
    isPaid: isPaidFlag,
    isPurchased: isPurchasedFlag,
    isPreview: isPreviewFlag,
    isExamActive: isExamActiveFlag,
    blocked: blockedFlag,
    device: slotContext.device,
    orientation: slotContext.orientation,
    width: availableWidth,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    pathname,
    search,
    hostname
  }), [
    loadingFlag, isSubscribedFlag, activePlanIds, isPaidFlag, isPurchasedFlag,
    isPreviewFlag, isExamActiveFlag, blockedFlag, slotContext.device,
    slotContext.orientation, availableWidth, viewport.width, viewport.height,
    pathname, search, hostname
  ]);

  const eligibility = useMemo(
    () => evaluateEligibility(resolvedConfig, placement, context),
    [resolvedConfig, placement, context]
  );
  const configSignature = useMemo(
    () => slotConfigSignature(resolvedConfig, placement),
    [resolvedConfig, placement]
  );
  const runKey = `${configSignature}|${slotContext.key}|${availableWidth}|${loadingFlag ? 1 : 0}|${isSubscribedFlag ? 1 : 0}|${activePlanIds.join(',')}|${isPaidFlag ? 1 : 0}|${isPurchasedFlag ? 1 : 0}|${isPreviewFlag ? 1 : 0}|${isExamActiveFlag ? 1 : 0}|${blockedFlag ? 1 : 0}`;

  useEffect(() => {
    if (!eligibility.eligible) return undefined;
    const node = wrapperRef.current;
    if (!node) return undefined;
    const measure = () => {
      const next = measureAvailableWidth(node);
      setAvailableWidth(previous => previous === next ? previous : next);
    };
    measure();
    let observer = null;
    const parent = node.parentElement;
    if (typeof ResizeObserver === 'function' && parent) {
      observer = new ResizeObserver(measure);
      observer.observe(parent);
    }
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [eligibility.eligible, placement, slotContext.key]);

  useEffect(() => {
    if (!eligibility.eligible || !wrapperRef.current || !containerRef.current) return undefined;
    if (collapsedKey === runKey) return undefined;
    if (!availableWidth) return undefined;
    ensureAdProviders();
    let cancelled = false;
    let started = false;
    let observer = null;
    let lifecycle = null;
    const wrapper = wrapperRef.current;
    const container = containerRef.current;

    const start = () => {
      if (cancelled || started || !container.isConnected) return;
      started = true;
      if (observer) observer.disconnect();
      setRenderState('loading');
      lifecycle = createSlotLifecycle({
        slotId: id,
        placement,
        config: resolvedConfig,
        context: { ...context, width: availableWidth },
        frequency: getSharedFrequencyEngine(),
        providerFor,
        onState(next, meta) {
          if (cancelled) return;
          if (next === 'filled') {
            setRenderState('filled');
            setCollapsedKey(null);
          } else if (next === 'empty') {
            setRenderState('empty');
            setCollapsedKey(runKey);
          }
          onStateChange?.(next, meta);
        },
        onEvent(type, data) {
          sendToLoggerX(type, 'ads', {
            ...data,
            resource_type: 'ad_placement',
            resource_id: placement
          });
        }
      });
      Promise.resolve(lifecycle.run(container)).then(result => {
        if (cancelled || result?.filled) return;
        setRenderState('empty');
        setCollapsedKey(runKey);
        onStateChange?.('empty', { reason: result?.reason });
      }).catch(() => {
        if (cancelled) return;
        setRenderState('empty');
        setCollapsedKey(runKey);
        onStateChange?.('empty', { reason: 'error' });
      });
    };

    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) start();
      }, { rootMargin: '300px' });
      observer.observe(wrapper);
    } else {
      start();
    }

    return () => {
      cancelled = true;
      if (observer) observer.disconnect();
      lifecycle?.destroy();
      try { container.replaceChildren(); } catch { /* ignore */ }
    };
    // runKey intentionally captures every config/access/device/width/route input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibility.eligible, runKey, placement, id, availableWidth]);

  if (!eligibility.eligible) return null;
  if (collapsedKey === runKey) return null;

  const filled = renderState === 'filled';
  const style = filled
    ? { width: '100%', textAlign: 'center', margin: 0, padding: 0, border: 0, background: 'transparent' }
    : {
        position: 'absolute',
        width: '1px',
        height: '1px',
        overflow: 'hidden',
        visibility: 'hidden',
        pointerEvents: 'none',
        opacity: 0
      };

  return (
    <div
      ref={wrapperRef}
      className={filled ? className : undefined}
      data-amx-slot={placement}
      data-amx-device={slotContext.device || 'unmatched'}
      data-amx-orientation={slotContext.orientation}
      data-ad-state={filled ? 'filled' : 'loading'}
      style={style}
    >
      <div ref={containerRef} style={{ width: '100%', margin: 0, padding: 0 }} />
    </div>
  );
}
