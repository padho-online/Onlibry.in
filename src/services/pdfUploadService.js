import { requestFileAdmin } from './fileAdminTransport';
import { syncFilesToD1 } from './d1Service';
import { clearCache } from './cacheService';
import { invalidateFileCache } from './cloudflareFileService';
import { adminApiFetch } from './adminApiClient.js';
const SHEET_URL = import.meta.env.VITE_SHEET_API_URL;
const sessions = new WeakMap();
const report = () => {};

/** Normalize a sheet or upload file record into the D1 catalog sync shape. */
export function normalizeFileForD1(file) {
  const id = String(file?.id || file?.fileId || file?.cloudflareKey || '').trim();
  const tags = typeof file?.tagsString === 'string' && file.tagsString.trim()
    ? file.tagsString.trim()
    : typeof file?.tags === 'string'
      ? file.tags.trim()
      : '';
  const isPremium = file?.isPremium === true || file?.isPremium === 'true' || file?.is_premium === 1 || file?.is_premium === true;
  const showOnWebsite = file?.showOnWebsite === true || file?.showOnWebsite === 'true' || file?.show_on_website === 1 || file?.show_on_website === true;
  const rawPrice = isPremium ? Number(file?.price) : 0;
  return {
    id,
    name: String(file?.name || file?.fileName || '').trim(),
    size: Number(file?.size ?? file?.fileSize) || 0,
    mimeType: String(file?.mimeType || file?.mime_type || 'application/pdf'),
    price: Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0,
    isPremium,
    showOnWebsite,
    tags,
    cloudflareKey: String(file?.cloudflareKey || id).trim()
  };
}

/** Clear all client-side file catalog caches after mutations. */
export function invalidateAllFileCaches() {
  clearCache('files');
  invalidateFileCache();
}

function processPdf(bytes, template, title, onProgress, signal, previewOnly = false) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdfTemplateWorker.js', import.meta.url), { type: 'module' });
    function finish(value, error) {
      signal?.removeEventListener('abort', cancel);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    function cancel() { finish(null, signal.reason); }
    signal?.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.error) finish(null, new Error(data.error));
      else if (data.result) finish(data.result);
      else onProgress(data.stage, data.current, data.total);
    };
    worker.onerror = () => finish(null, new Error('PDF processor could not start.'));
    worker.onmessageerror = () => finish(null, new Error('PDF processor returned an invalid response.'));
    worker.postMessage({ bytes, template, title, previewOnly }, [bytes]);
  });
}

export async function preparePdf(file, template, title, onProgress = report, signal, previewOnly = false) {
  onProgress('Preparing PDF');
  const bytes = await file.arrayBuffer();
  const result = await processPdf(bytes, template, title, onProgress, signal, previewOnly);
  return new Blob([result], { type: 'application/pdf' });
}

export function isPdf(file) {
  return file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');
}

export async function uploadDocument(file, { template = null, title = file.name, onProgress = report } = {}) {
  const key = JSON.stringify([template, title]);
  let session = sessions.get(file);
  if (!session || session.key !== key) {
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 75);
    session = { key, fileId: Date.now() + '_' + crypto.randomUUID() + '_' + name };
    sessions.set(file, session);
  }
  if (session.result) return session.result;
  if (session.uploading) return session.uploading;
  session.uploading = (async () => {
    session.blob ||= isPdf(file) ? await preparePdf(file, template, title, onProgress) : file;
    onProgress('Uploading');
    const form = new FormData();
    form.append('file', session.blob, file.name);
    form.append('fileId', session.fileId);
    form.append('fileName', title);
    const response = await requestFileAdmin('/upload', {
      method: 'POST', body: form
    }, { idempotent: true, idempotencyKey: session.fileId, maxAttempts: 2 });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'Upload failed.');
    session.result = { ...result, fileId: result.fileId || session.fileId, fileSize: session.blob.size, mimeType: session.blob.type };
    session.blob = null;
    return session.result;
  })();
  try { return await session.uploading; }
  finally { session.uploading = null; }
}

export async function publishUploadedDocument(file, record) {
  const session = sessions.get(file);
  if (session?.result?.fileId !== record.fileId) throw new Error('Upload must complete before the file record can be saved.');
  if (session.published) return;
  if (session.publishing) return session.publishing;
  session.publishing = (async () => {
    if (!session.sheetPublished) {
      if (session.publishAttempted) {
        const response = await adminApiFetch(SHEET_URL + '?' + new URLSearchParams({ admin: 'true' }), { cache: 'no-store' }, { module: 'Files', retry: true });
        const listing = await response.json();
        if (!response.ok || !listing.success || !Array.isArray(listing.files))
          throw new Error('Could not check whether the previous attempt saved the file. Retry once the catalog responds.');
        if (listing.files.some(item => item.id === record.fileId && item.cloudflareKey === record.cloudflareKey)) {
          session.sheetPublished = true;
        }
      }
      if (!session.sheetPublished) {
        session.publishAttempted = true;
        const response = await adminApiFetch(SHEET_URL + '?' + new URLSearchParams({ ...record, action: 'add' }), { cache: 'no-store' }, { module: 'Files', retry: false });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || 'Sheet did not save the file.');
        session.sheetPublished = true;
      }
    }
    if (!session.d1Synced) {
      const syncResult = await syncFilesToD1([normalizeFileForD1(record)]);
      if (!syncResult?.success) {
        throw new Error(syncResult?.error || 'File saved to Sheet, but D1 catalog sync failed. Retry to publish the link.');
      }
      session.d1Synced = true;
    }
    invalidateAllFileCaches();
    session.published = true;
  })();
  try { await session.publishing; }
  finally { session.publishing = null; }
}
