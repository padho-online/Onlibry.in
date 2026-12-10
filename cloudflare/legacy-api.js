import { engines } from './routes.js';

const index = () => import('../api/indexx.js');
const standalone = {
  '/api/indexx': index,
  '/api/instagram': () => import('../api/instagram.js'),
  '/api/instagram-autodetect': () => import('../api/instagram-autodetect.js'),
  '/api/instagram-scheduler': () => import('../api/instagram-scheduler.js'),
  '/api/pdf-fetch': () => import('../api/pdf-fetch.js'),
  '/api/sync-users': () => import('../api/sync-users.js'),
};

export function legacyApi(path) {
  if (Object.hasOwn(standalone, path)) return standalone[path];
  return Object.hasOwn(engines, path) ? index : null;
}

export async function invokeLegacyRead(path, req, res, load) {
  if (Object.hasOwn(engines, path)) req.query.engine = engines[path];
  return (await load()).default(req, res);
}
