const prefix = 'onlibry-render/preview-v3/';
const stateKey = prefix + 'state.json';
const second = 1000;
const day = 86400 * second;
const launchInterval = 21 * second;
// Allow for an interrupted request and Browser Run's idle-session timeout.
const leaseDuration = 120 * second;
const minimumRunWindow = 15 * second;
// Cloudflare Workers Free allows 600 s/day; keep 15 s of margin.
const dailyBrowserBudget = 585 * second;
const maxPending = 24;
const maxDailyCovers = 48;
const maxAttempts = 5;

export class RenderCapacityError extends Error {
  constructor(retryAt) {
    super('Rendering capacity is temporarily unavailable');
    this.code = 'BROWSER_CAPACITY';
    this.status = 429;
    this.retryAt = retryAt;
  }
}

export class RenderTimeoutError extends Error {
  constructor(retryAt) {
    super('Rendering timed out; it will retry');
    this.code = 'RENDER_TIMEOUT';
    this.status = 504;
    this.retryAt = retryAt;
  }
}

export function retryRenderAt(error, attempt, now = Date.now()) {
  if (error?.code !== 'BROWSER_CAPACITY' && error?.code !== 'RENDER_TIMEOUT' && error?.status !== 429) return null;
  return Math.max(error.retryAt || 0, now + Math.min(15 * 60, 30 * 2 ** Math.min(attempt, 5)) * second);
}

export const coverObjectKey = id => prefix + 'covers/' + id + '.png';

export async function coverId(title, category) {
  const bytes = new TextEncoder().encode(JSON.stringify([title, category]));
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
}

export function createRenderQueue(bucket, clock = Date.now) {
  async function update(change) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const current = await bucket.get(stateKey);
      const now = clock();
      const utcDay = Math.floor(now / day);
      const state = current ? await current.json() : { jobs: {}, lease: null, nextLaunch: 0 };
      if (state.utcDay !== utcDay) {
        state.utcDay = utcDay;
        state.admitted = 0;
        state.browserMs = state.lease?.until > now ? leaseDuration : 0;
        state.jobs = Object.fromEntries(Object.entries(state.jobs).filter(([, job]) => job.status !== 'failed'));
      }
      const result = change(state, now);
      if (!result.write) return result.value;
      const onlyIf = current ? { etagMatches: current.etag } : { etagDoesNotMatch: '*' };
      if (await bucket.put(stateKey, JSON.stringify(state), { onlyIf })) return result.value;
    }
    throw new RenderCapacityError(clock() + 2 * second);
  }

  function requireLease(state, lease, now) {
    if (state.lease?.id !== lease.id || state.lease.until <= now) throw new RenderCapacityError(now + launchInterval);
  }

  return {
    async enqueue(id, title, category) {
      return update((state, now) => {
        if (state.jobs[id]) return { value: state.jobs[id] };
        if (state.admitted >= maxDailyCovers) throw new RenderCapacityError((state.utcDay + 1) * day);
        if (Object.keys(state.jobs).length >= maxPending) throw new RenderCapacityError(now + launchInterval);
        const job = { id, title, category, attempts: 0, due: now, status: 'pending' };
        state.jobs[id] = job;
        state.admitted++;
        return { write: true, value: job };
      });
    },

    async reserve({ covers = false } = {}) {
      const id = crypto.randomUUID();
      return update((state, now) => {
        if (covers && !Object.values(state.jobs).some(job => job.status !== 'failed' && job.due <= now)) return {};
        if (state.lease?.until > now) throw new RenderCapacityError(Math.max(now + 2 * second, state.nextLaunch));
        if (state.nextLaunch > now) throw new RenderCapacityError(state.nextLaunch);
        const remaining = dailyBrowserBudget - state.browserMs;
        if (remaining < minimumRunWindow) throw new RenderCapacityError((state.utcDay + 1) * day);
        // Use the time that is left today instead of refusing the whole session
        // because a full 120 s reservation does not fit.
        const charge = Math.min(leaseDuration, remaining);
        state.lease = { id, started: now, until: now + charge, charge, utcDay: state.utcDay };
        state.browserMs += charge;
        state.nextLaunch = now + launchInterval;
        return { write: true, value: state.lease };
      });
    },

    async ready(lease) {
      return update((state, now) => {
        requireLease(state, lease, now);
        return { value: Object.values(state.jobs).filter(job => job.status !== 'failed' && job.due <= now).slice(0, 6) };
      });
    },

    async complete(lease, id, error) {
      return update((state, now) => {
        requireLease(state, lease, now);
        const job = state.jobs[id];
        if (!job) return {};
        if (error) {
          job.attempts++;
          job.status = job.attempts >= maxAttempts ? 'failed' : 'pending';
          job.due = retryRenderAt(error, job.attempts, now) ?? now + (2 ** job.attempts) * 15 * second;
          if (job.status === 'failed') job.due = (state.utcDay + 1) * day;
        } else {
          delete state.jobs[id];
        }
        return { write: true };
      });
    },

    async release(lease, confirmedClosed) {
      return update((state, now) => {
        if (state.lease?.id !== lease.id || !confirmedClosed || now > lease.until) return {};
        const elapsed = Math.max(second, now - lease.started);
        const charged = lease.charge ?? leaseDuration;
        if (lease.utcDay === state.utcDay) state.browserMs = Math.max(0, state.browserMs - Math.max(0, charged - elapsed));
        state.lease = null;
        return { write: true };
      });
    },
  };
}
