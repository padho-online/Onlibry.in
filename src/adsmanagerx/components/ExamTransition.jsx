import {useEffect, useMemo} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {useAdsConfig} from '../context/AdsContext';
import {useHomepageAdAccess} from '../hooks/useHomepageAdAccess';
import {canShowAd, normalizeConfig} from '../config.js';
import {evaluateEligibility} from '../core/eligibilityEngine.js';
import {resolveSlotContext} from '../core/deviceResolver.js';
import {selectCandidates} from '../core/adSelector.js';
import {mergeFrequency} from '../core/frequencyEngine.js';
import {getSharedFrequencyEngine} from '../core/providerRegistry.js';
import {requestExamInterstitial} from '../services/examInterstitial.js';

export default function ExamTransition({
  paper, placement, href, kind
}) {
  const config = useAdsConfig();
  const {user, loading} = useAuth();
  const normalizedConfig = useMemo(() => normalizeConfig(config), [config]);

  const resourceType =
    kind === 'mock' ? 'mocktest' : kind;

  const access = useHomepageAdAccess({
    resourceType,
    resourceId: paper?.id,
    user,
    loading,
    enabled: normalizedConfig.enabled && !!paper?.id
  });

  const route = typeof window !== 'undefined' ? window.location : { pathname: '/', search: '', hostname: '' };
  const slotContext = useMemo(() => resolveSlotContext({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
    pathname: route.pathname,
    search: route.search,
    config: normalizedConfig
  }), [normalizedConfig, route.pathname, route.search]);
  const hostname = route.hostname || '';
  const context = useMemo(() => ({
    loading: access?.loading !== false,
    isSubscribed: access?.isSubscribed === true,
    isPaid: access?.isPaid === true,
    isPurchased: access?.isPurchased === true,
    isPreview: access?.isPreview === true,
    isExamActive: access?.isExamActive === true,
    device: slotContext.device,
    orientation: slotContext.orientation,
    hostname,
    pathname: route.pathname
  }), [
    access?.loading, access?.isSubscribed, access?.isPaid, access?.isPurchased,
    access?.isPreview, access?.isExamActive, slotContext.device, slotContext.orientation,
    hostname, route.pathname
  ]);

  const eligible =
    paper?.isFree === true &&
    !!paper?.id &&
    !!user?.uid &&
    hostname === 'onlibry.in' &&
    evaluateEligibility(normalizedConfig, placement, context).eligible &&
    normalizedConfig.providers.google?.enabled === true &&
    canShowAd(normalizedConfig, placement, {loading: false});

  useEffect(() => {
    if (!eligible) return undefined;
    const frequency = getSharedFrequencyEngine();
    const entry = normalizedConfig.unifiedPlacements?.[placement];
    const profile = context.device ? normalizedConfig.deviceProfiles?.[context.device] : null;
    if (!frequency.canServe(placement, mergeFrequency(entry?.frequency, profile?.frequency))) return undefined;
    const candidates = selectCandidates({
      rawConfig: normalizedConfig,
      placement,
      context,
      frequency
    });
    if (!candidates.some(candidate => candidate.provider === 'google')) return undefined;

    return requestExamInterstitial({
      placement,
      config: normalizedConfig,
      access: {loading: false},
      onState(state) {
        if (state === 'filled') frequency.recordImpression(placement);
      }
    });
  }, [eligible, placement, user?.uid, paper?.id, normalizedConfig, context]);

  return (
    <div className="max-w-xl mx-auto text-center py-12 px-4">
      <h2 className="text-xl font-semibold mb-4">
        {placement.endsWith('_start')
          ? 'Ready to start?'
          : 'Your result is saved'}
      </h2>

      <a
        href={href}
        className="inline-block px-6 py-3 bg-green-600 text-white rounded-lg"
      >
        {placement.endsWith('_start')
          ? 'Start test'
          : 'View result'}
      </a>
    </div>
  );
}
