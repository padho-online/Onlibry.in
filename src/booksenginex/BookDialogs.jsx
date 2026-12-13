import React, { useEffect, useRef, useState } from 'react';
import { requestBooks } from './client';

export function BookDialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return <dialog ref={ref} className="books-dialog" aria-label={title} onCancel={event => {
    event.preventDefault();
    onClose();
  }}>
    <header><h2>{title}</h2><button type="button" aria-label="Close" onClick={onClose}>×</button></header>
    {children}
  </dialog>;
}

export function DeleteBookDialog({ id, user, onClose, onDeleted }) {
  const [impact, setImpact] = useState(null);
  const [phase, setPhase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    requestBooks('delete-impact', { user, params: { id }, signal: controller.signal })
      .then(setImpact).catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [id, user]);
  const locked = impact && (impact.commercial || impact.readerData || impact.rendering || impact.status === 'published');
  return <BookDialog title="Delete book" onClose={() => { if (!phase) onClose(); }}>
    {error && <p role="alert">{error}</p>}
    {!impact && !error && <p role="status">Checking deletion impact…</p>}
    {impact && <form className="books-form" onSubmit={async event => {
      event.preventDefault();
      if (locked || confirmation !== impact.slug || phase) return;
      setPhase('Deleting…');
      setError('');
      try {
        await requestBooks('delete', { user, body: { id, revision: impact.revision, confirmation } });
        onDeleted();
      } catch (problem) { setError(problem.message); }
      finally { setPhase(''); }
    }}>
      <strong>{impact.title}</strong>
      <dl className="books-impact">
        {Object.entries({ Status: impact.status, Chapters: impact.units, Topics: impact.topics, Questions: impact.questions,
          Versions: impact.versions, 'Generated PDFs': impact.pdfs }).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {Boolean(impact.commercial) && <p>This book has a purchase, reservation, or potentially applicable subscription grant. Contact the commerce administrator to review customer access before retirement.</p>}
      {Boolean(impact.readerData) && <p>This book has saved student records. Archive it to preserve those records.</p>}
      {Boolean(impact.rendering) && <p>A PDF is rendering. Try the deletion review again once the job finishes.</p>}
      {impact.status === 'published' && <p>Unpublish the book before permanent deletion.</p>}
      {!locked && <>
        <p>Permanent deletion removes the draft and its publications, along with their catalog, PDF and media references. Shared media stays available. Existing disconnected copies expire on their device.</p>
        <label>Type <strong>{impact.slug}</strong> to confirm
          <input value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" />
        </label>
      </>}
      <div className="books-actions">
        <button type="button" disabled={Boolean(phase)} onClick={onClose}>Cancel</button>
        {!locked && <button type="submit" className="books-danger" disabled={Boolean(phase) || confirmation !== impact.slug}>
          {phase || 'Permanently delete'}
        </button>}
      </div>
    </form>}
  </BookDialog>;
}
