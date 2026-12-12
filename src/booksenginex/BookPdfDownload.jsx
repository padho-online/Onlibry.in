import React, { useEffect, useState } from 'react';
import { requestBooks } from './client';

const active = state => state === 'queued' || state === 'rendering';

export default function BookPdfDownload({ book, user }) {
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { slug, version } = book;

  useEffect(() => {
    if (!active(job?.state) || error) return;
    const controller = new AbortController();
    const delay = Math.max(5000, Math.min(30000, job.retryAt - Date.now()));
    const timer = setTimeout(() => {
      requestBooks('pdf-status', { user, signal: controller.signal, params: { slug, version } })
        .then(next => { if (!controller.signal.aborted) setJob(next); })
        .catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    }, delay);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job, user, slug, version, error]);

  async function prepare() {
    setBusy(true);
    setError('');
    try { setJob(await requestBooks('pdf-request', { user, body: { slug, version } })); }
    catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  async function download() {
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams({ action: 'pdf-download', slug, version });
      const response = await fetch('/api/books?' + params, {
        headers: { Authorization: 'Bearer ' + await user.getIdToken() }, cache: 'no-store',
      });
      if (!response.ok || response.headers.get('Content-Type') !== 'application/pdf') {
        const problem = await response.json().catch(() => ({}));
        if (response.status === 404) setJob(null);
        throw new Error(problem.error || 'Book PDF download is unavailable');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = slug + '.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }

  return <div className="books-actions">
    {active(job?.state) && !error ? <p role="status">Preparing book PDF…</p> :
      job?.state === 'failed' ? <p role="status">This publication’s PDF could not be prepared.</p> :
        <button type="button" disabled={busy} onClick={job?.state === 'ready' ? download : prepare}>
          {job?.state === 'ready' ? 'Download PDF' : 'Prepare PDF'}
        </button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
