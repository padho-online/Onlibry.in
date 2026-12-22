/**
 * Runs one provider candidate with a hard timeout and deterministic cleanup.
 * Any failure, timeout, throw or explicit `{filled:false}` resolves to a
 * collapsed result so the fallback engine can try the next candidate.
 */
export async function renderCandidate({
  provider,
  candidate,
  renderOptions,
  timeoutMs = 8000,
  signal
}) {
  if (!provider || typeof provider.render !== 'function') {
    return { filled: false, reason: 'provider_missing' };
  }
  if (signal?.aborted) return { filled: false, reason: 'aborted' };
  if (
    typeof provider.isConfigured === 'function'
  ) {
    let configured;
    try {
      configured = provider.isConfigured(candidate, renderOptions);
    } catch {
      configured = false;
    }
    if (!configured) return { filled: false, reason: 'unconfigured' };
  }

  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  signal?.addEventListener('abort', abortFromParent, { once: true });
  let timer = null;
  let timedOut = false;
  const timeoutPromise = new Promise(resolve => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      resolve({ filled: false, reason: 'timeout' });
    }, Math.max(1, Number(timeoutMs) || 8000));
  });

  let result;
  try {
    const renderPromise = Promise.resolve(provider.render({
      ...renderOptions,
      candidate,
      signal: controller.signal
    }));
    result = await Promise.race([renderPromise, timeoutPromise]);
  } catch {
    result = { filled: false, reason: 'error' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromParent);
  }

  if (!result || result.filled !== true) {
    if (typeof result?.cleanup === 'function') {
      try { result.cleanup(); } catch { /* ignore */ }
    }
    controller.abort();
    return {
      filled: false,
      reason: result?.reason || (timedOut ? 'timeout' : 'empty')
    };
  }

  const cleanup = typeof result.cleanup === 'function' ? result.cleanup : () => {};
  return {
    filled: true,
    candidate,
    result,
    cleanup: () => {
      try { cleanup(); } catch { /* ignore */ }
      controller.abort();
    }
  };
}

/**
 * Tries the ordered provider chain until one fills. Every failed attempt is
 * cleaned up immediately; if the whole chain fails, nothing remains in the DOM.
 */
export async function renderWithFallback({
  candidates,
  providerFor,
  renderOptions,
  timeoutMs = 8000,
  signal,
  onAttempt
}) {
  const attempts = [];
  if (!Array.isArray(candidates) || !candidates.length) {
    return { filled: false, attempts, reason: 'no_candidates' };
  }
  for (const candidate of candidates) {
    if (signal?.aborted) return { filled: false, attempts, reason: 'aborted' };
    let provider;
    try {
      provider = providerFor(candidate.provider);
    } catch {
      provider = null;
    }
    onAttempt?.(candidate);
    let attempt;
    try {
      attempt = await renderCandidate({
        provider,
        candidate,
        renderOptions,
        timeoutMs,
        signal
      });
    } catch {
      attempt = { filled: false, reason: 'error' };
    }
    attempts.push({ provider: candidate.provider, filled: attempt.filled === true, reason: attempt.reason || (attempt.filled ? 'filled' : 'empty') });
    if (attempt.filled) {
      return {
        filled: true,
        candidate,
        cleanup: attempt.cleanup,
        attempts,
        result: attempt.result
      };
    }
  }
  return { filled: false, attempts, reason: attempts.at(-1)?.reason || 'empty' };
}
