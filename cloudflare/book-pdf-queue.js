import { processBookPdf } from '../booksenginex/pdf-jobs.mjs';
import { renderBookPrint } from '../booksenginex/pdf-print.mjs';
import { withRenderingBrowser } from './render-session.js';

export function drainBookPdfQueue(env) {
  if (env.BOOKS_ENGINE_ENABLED !== 'true' || !env.BOOKS_DB || !env.RENDER_JOBS || !env.RENDER_BROWSER) {
    return Promise.resolve({ completed: 0 });
  }
  return processBookPdf({
    db: env.BOOKS_DB,
    bucket: env.RENDER_JOBS,
    render: (book, assets) => withRenderingBrowser(browser => renderBookPrint(browser, book, assets, env.RENDER_JOBS)),
  });
}
