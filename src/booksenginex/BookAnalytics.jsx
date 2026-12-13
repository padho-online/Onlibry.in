import React, { useEffect, useState } from 'react';
import { bookActivityLabels } from '../../booksenginex/activity.mjs';
import { requestBooks } from './client';

export default function BookAnalytics({ id, user }) {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReport(null);
    setError('');
    requestBooks('analytics', { params: { id }, user, signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setReport(data);
    }).catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [id, user, open]);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Book activity</summary>
    {open && (report ? <>
      <p>Last {report.days} days, including today. Signed-in activity is counted once per day for each user and location.</p>
      <div className="books-stat-grid">
        {Object.entries(bookActivityLabels).map(([kind, label]) => <div className="books-stat" key={kind}>
          <span className="books-stat-label">{label}</span>
          <span className="books-stat-value">{report.totals[kind] ?? 0}</span>
        </div>)}
      </div>
    </> : error ? <p role="alert">{error}</p> : <p role="status">Loading book activity…</p>)}
  </details>;
}
