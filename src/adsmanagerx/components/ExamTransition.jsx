import {useEffect} from 'react';
import {useAuth} from '../../contexts/AuthContext';
import {useAdsConfig} from '../context/AdsContext';
import {useHomepageAdAccess} from '../hooks/useHomepageAdAccess';
import {canShowAd} from '../config.js';
import {requestExamInterstitial} from '../services/examInterstitial.js';

export default function ExamTransition({
  paper, placement, href, onSkip, kind
}) {
  const config = useAdsConfig();
  const {user, loading} = useAuth();

  const resourceType =
    kind === 'mock' ? 'mocktest' : kind;

  const access = useHomepageAdAccess({
    resourceType,
    resourceId: paper?.id,
    user,
    loading,
    enabled: config.enabled && !!paper?.id
  });

  const eligible =
    paper?.isFree === true &&
    !!paper?.id &&
    !!user?.uid &&
    canShowAd(config, placement, access) &&
    location.hostname === 'onlibry.in';

  useEffect(() => {
    if (!eligible) return;

    return requestExamInterstitial({
      placement,
      config,
      access
    });
  }, [eligible, placement, user?.uid, paper?.id]);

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
