import { renderCoverPng } from './blog-og.js';
import { coverId, coverObjectKey, createRenderQueue, RenderCapacityError } from './render-queue.js';
import { withRenderSession, withRenderingBrowser } from './render-session.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function drainCoverQueue(env) {
  const queue = createRenderQueue(env.RENDER_JOBS);
  const lease = await queue.reserve({ covers: true });
  if (!lease) return { completed: 0 };

  return withRenderSession(async () => {
    let completed = 0;
    // A short collection window lets cold requests share one browser launch.
    await delay(400);
    for (let round = 0; round < 2; round++) {
      const jobs = await queue.ready(lease);
      if (!jobs.length) break;
      for (const job of jobs) {
        if (Date.now() - lease.started > 22_000) return { completed };
        const key = coverObjectKey(job.id);
        try {
          if (!(await env.RENDER_JOBS.head(key))) {
            const image = await withRenderingBrowser(browser => renderCoverPng(browser, env, job));
            await env.RENDER_JOBS.put(key, image, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'image/png' } });
          }
          await queue.complete(lease, job.id);
          completed++;
        } catch (error) {
          await queue.complete(lease, job.id, error);
          // A launch failure or timeout applies to the session, not the rest of the batch.
          if (error?.status === 429 || error?.code === 'BROWSER_CAPACITY' || error?.code === 'RENDER_TIMEOUT') return { completed, deferred: true };
        }
      }
    }
    return { completed };
  }, { queue, lease, maxRunMs: 28_000 });
}

export async function queueCoverImage(env, context, title, category) {
  const id = await coverId(title, category);
  const prebuilt = await env.ASSETS.fetch(new URL(`/render-assets/covers/${id}.png`, env.RENDER_ASSET_ORIGIN));
  if (prebuilt.ok && prebuilt.headers.get('Content-Type') === 'image/png') return new Uint8Array(await prebuilt.arrayBuffer());
  const key = coverObjectKey(id);
  const cached = await env.RENDER_JOBS.get(key);
  if (cached) return new Uint8Array(await cached.arrayBuffer());

  const queue = createRenderQueue(env.RENDER_JOBS);
  const job = await queue.enqueue(id, title, category);
  if (job.due > Date.now()) throw new RenderCapacityError(job.due);

  let waitUntil = Date.now() + 21_000;
  const drain = drainCoverQueue(env).catch(error => {
    if (error?.retryAt) waitUntil = error.retryAt;
  });
  context.waitUntil(drain);
  await Promise.race([drain, delay(1900)]);
  for (const pause of [0, 1200, 2200, 3400]) {
    if (pause) await delay(pause);
    const object = await env.RENDER_JOBS.get(key);
    if (object) return new Uint8Array(await object.arrayBuffer());
  }
  throw new RenderCapacityError(Math.max(Date.now() + 2_000, waitUntil));
}
