import { useEffect, useState } from 'react';
import { readBrandingStudio } from '../../services/pdfBranding';
import { preparePdf } from '../../services/pdfUploadService';
import PdfViewer from '../../viewer/PdfViewer';

export function usePdfTemplates() {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    readBrandingStudio()
      .then(studio => { if (live) setState({ studio }); })
      .catch(error => { if (live) setState({ error }); });
    return () => { live = false; };
  }, [attempt]);
  return { ...state, retry: () => { setState({}); setAttempt(value => value + 1); } };
}

export function resolvePdfTemplate(studio, choice) {
  if (choice === 'none') return null;
  if (!studio) throw new Error('PDF templates are still loading. Choose No Template to upload the original PDF.');
  const id = choice === 'default' ? studio.active : choice;
  if (!id) return null;
  const record = studio.templates[id];
  if (!record) throw new Error('Selected PDF template is unavailable.');
  return { id, design: record.design };
}

export function PdfTemplatePicker({ library, value, onChange, disabled }) {
  const { studio, error, retry } = library;
  return <div className="min-w-0 space-y-1 text-sm">
    <label className="block">PDF template
      <select className="ml-2 max-w-full rounded border px-2 py-1" value={value} disabled={disabled}
        onChange={event => onChange(event.target.value)}>
        <option value="default">Default{studio ? studio.active ? ' · ' + studio.templates[studio.active]?.name : ' · No template configured' : ''}</option>
        <option value="none">No Template</option>
        {Object.entries(studio?.templates || {}).map(([id, record]) => <option key={id} value={id}>{record.name}</option>)}
      </select>
    </label>
    {!studio && (error ? <p role="alert">{error.message} <button type="button" onClick={retry} className="underline">Retry</button></p> :
      <p role="status">Loading saved templates…</p>)}
  </div>;
}

export function PdfUploadPreview({ file, template, title, delay = 0 }) {
  const [state, setState] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    let url;
    const timer = setTimeout(() => preparePdf(file, template, title, (stage, current, total) => {
      if (!controller.signal.aborted) setState({ file, template, stage: total ? stage + ' ' + current + ' / ' + total : stage });
    }, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setState({ file, template, url });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ file, template, error });
    }), delay);
    return () => { clearTimeout(timer); controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file, template, title, delay]);
  if (state.file !== file || state.template !== template) return <p role="status" className="text-sm">Updating PDF preview…</p>;
  if (state.error) return <p role="alert" className="text-sm text-red-700">Failed. {state.error.message}</p>;
  if (!state.url) return <p role="status" className="text-sm">{state.stage || 'Preparing PDF'}</p>;
  return <div className="h-[36rem] overflow-hidden rounded-lg border" aria-label="Processed PDF preview">
    <PdfViewer pdfUrl={state.url} fileName={title} />
  </div>;
}
