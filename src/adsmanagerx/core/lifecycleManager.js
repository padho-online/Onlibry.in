import { evaluateEligibility } from './eligibilityEngine.js';
import { selectCandidates } from './adSelector.js';
import { renderWithFallback } from './fallbackEngine.js';
import { createFrequencyEngine, mergeFrequency } from './frequencyEngine.js';

/**
 * Owns one ad slot's complete lifecycle: eligibility, frequency cap, provider
 * chain, timeout, fallback and cleanup. A slot that does not end in `filled`
 * must be treated as fully collapsed by the caller (state `empty`).
 */
export function createAdLifecycleManager({
  slotId,
  placement,
  config,
  context = {},
  frequency = createFrequencyEngine(),
  providerFor,
  timeoutMs,
  onState = () => {},
  onEvent = () => {}
}) {
  let destroyed = false;
  let activeCleanup = null;
  let activeAbort = null;

  return {
    async run(container) {
      if (destroyed) return { filled: false, reason: 'destroyed' };
      const checked = evaluateEligibility(config, placement, context);
      if (!checked.eligible) {
        onState('empty', { reasons: checked.reasons });
        return { filled: false, reason: checked.reasons[0] || 'ineligible' };
      }
      const resolvedConfig = checked.config;
      const entry = checked.placement;
      const profile = checked.deviceProfile;
      const resolvedContext = {
        ...context,
        device: checked.device,
        orientation: checked.orientation
      };
      if (!frequency.canServe(placement, mergeFrequency(entry.frequency, profile?.frequency))) {
        onState('empty', { reason: 'frequency_cap' });
        return { filled: false, reason: 'frequency_cap' };
      }
      const candidates = selectCandidates({
        rawConfig: resolvedConfig,
        placement,
        context: resolvedContext,
        frequency,
        now: context.now,
        device: checked.device
      });
      if (!candidates.length) {
        onState('empty', { reason: 'no_candidates' });
        onEvent('ad_no_fill', { reason: 'no_candidates', provider: null, candidate: null });
        return { filled: false, reason: 'no_candidates' };
      }
      if (destroyed) return { filled: false, reason: 'destroyed' };
      onState('loading');
      const controller = new AbortController();
      activeAbort = controller;
      const effectiveTimeout = timeoutMs
        ?? context.timeoutMs
        ?? resolvedConfig.settings?.providerTimeoutMs
        ?? 8000;
      const result = await renderWithFallback({
        candidates,
        providerFor,
        timeoutMs: effectiveTimeout,
        signal: controller.signal,
        onAttempt(candidate) {
          onEvent('ad_request', {
            provider: candidate.provider,
            unitId: candidate.unitId || null,
            campaignId: candidate.campaignId || null,
            creativeId: candidate.creative?.id || null,
            status: 'requested'
          });
        },
        renderOptions: {
          container,
          slotId,
          placement,
          config: resolvedConfig,
          context: resolvedContext,
          width: resolvedContext.width,
          onProviderEvent(type, data = {}) {
            onEvent(type, data);
          }
        }
      });
      if (destroyed) {
        try { result.cleanup?.(); } catch { /* ignore */ }
        return { filled: false, reason: 'destroyed' };
      }
      if (result.filled) {
        activeCleanup = result.cleanup;
        frequency.recordImpression(placement);
        onState('filled', { provider: result.candidate.provider, candidate: result.candidate });
        onEvent('ad_impression', {
          provider: result.candidate.provider,
          unitId: result.candidate.unitId || null,
          campaignId: result.candidate.campaignId || null,
          creativeId: result.candidate.creative?.id || null,
          status: 'served'
        });
        return result;
      }
      const timeoutOccurred = result.attempts.some(attempt => attempt.reason === 'timeout');
      onState('empty', { reason: result.reason, attempts: result.attempts });
      onEvent('ad_no_fill', {
        provider: result.attempts.at(-1)?.provider || null,
        reason: result.reason || 'empty',
        timeout: timeoutOccurred,
        attempts: result.attempts,
        status: timeoutOccurred ? 'timeout' : 'empty'
      });
      return result;
    },

    destroy() {
      destroyed = true;
      try { activeAbort?.abort(); } catch { /* ignore */ }
      activeAbort = null;
      if (activeCleanup) {
        try { activeCleanup(); } catch { /* ignore */ }
        activeCleanup = null;
      }
    }
  };
}
