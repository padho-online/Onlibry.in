import React, { useState } from 'react';
import { columns, detectColumns, parseDelimited, previewRows } from '../../booksenginex/import.mjs';
import { validateBook } from '../../booksenginex/content.mjs';
import { htmlToContent } from './html';

function readExcel(file) {
  const worker = new Worker(new URL('./spreadsheet.worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const dispose = () => { clearTimeout(timeout); worker.terminate(); };
    const timeout = setTimeout(() => { dispose(); reject(new Error('Spreadsheet processing timed out.')); }, 8000);
    worker.onmessage = ({ data }) => {
      dispose();
      if (data.error) reject(new Error(data.error));
      else resolve(data.rows);
    };
    worker.onerror = () => { dispose(); reject(new Error('Spreadsheet processing failed.')); };
    worker.postMessage(file);
  });
}

export default function BulkImport({ book, onApply, structured = true }) {
  const [source, setSource] = useState(null);
  const [mapping, setMapping] = useState({});
  const [replace, setReplace] = useState(false);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    setSource(null);
    setPlan(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('File exceeds the 2 MiB import limit.');
      const ext = file.name.toLowerCase().split('.').at(-1);
      if (['json','html','xhtml'].includes(ext)) {
        const text = await file.text();
        const content = ext === 'json' ? JSON.parse(text) : htmlToContent(text);
        validateBook({ ...book, content });
        setSource({ content });
        return;
      }
      if (!['csv','tsv','txt','xlsx'].includes(ext)) throw new Error('Choose XLSX, CSV, TSV, pipe-delimited TXT, JSON or HTML.');
      const rows = ext === 'xlsx' ? await readExcel(file) :
        parseDelimited(await file.text(), { csv: ',', tsv: '\t', txt: '|' }[ext]);
      const [header, ...data] = rows;
      if (!header?.length || !data.length) throw new Error('Include a header and at least one data row.');
      setSource({ header, rows: data });
      setMapping(detectColumns(header));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  function preview() {
    setPlan(null);
    setError('');
    try {
      if (source.content) {
        const content = replace ? source.content : { ...book.content, units: [...book.content.units, ...source.content.units] };
        const { counts } = validateBook({ ...book, content });
        setPlan({ content, added: [], issues: [], description: counts.units + ' units and ' + counts.blocks + ' blocks after import', book });
      } else setPlan({ ...previewRows({ book, rows: source.rows, mapping, replace }), book });
    } catch (error) { setError(error.message); }
  }
  return <section aria-label="Bulk import">
    <h3>Bulk import</h3>
    <p>Include column headings in the first row of a spreadsheet or text file. XLSX imports the first worksheet.</p>
    <div className="books-actions">
      <a href="/books-import-sample.xlsx" download>Sample XLSX</a>
      {['csv','tsv','txt'].map(ext => <a key={ext} download={'books-import.' + ext}
        href={'data:text/plain;charset=utf-8,' + encodeURIComponent([
          ['unit', 'topic', 'type', 'text', 'answer', 'optionA', 'optionB', 'correct'],
          ['Mechanics', 'Motion', 'mcq', 'What is speed?', '', 'Distance per time', 'Distance times time', 'A'],
        ].map(row => row.join({ csv: ',', tsv: '\t', txt: '|' }[ext])).join('\n'))}>Sample {ext.toUpperCase()}</a>)}
    </div>
    <label>Import file<input type="file" accept={'.xlsx,.csv,.tsv,.txt' + (structured ? ',.json,.html,.xhtml' : '')} disabled={busy}
      onChange={event => { load(event.target.files[0]); event.target.value = ''; }} /></label>
    {source && <>
      {source.header && <div className="books-actions">{columns.map(field => <label key={field}>{field}
        <select value={mapping[field]} onChange={event => { setPlan(null); setMapping({ ...mapping, [field]: Number(event.target.value) }); }}>
          <option value={-1}>Unmapped</option>
          {source.header.map((value, i) => <option key={i} value={i}>{String(value || 'Column ' + (i + 1))} ({i + 1})</option>)}
        </select></label>)}</div>}
      <label>Import operation<select value={replace ? 'replace' : 'append'} onChange={event => { setReplace(event.target.value === 'replace'); setPlan(null); }}>
        <option value="append">Append to draft</option><option value="replace">Replace draft content</option>
      </select></label>
      <button type="button" onClick={preview}>Review import</button>
    </>}
    {plan && <>
      <p>{plan.description || plan.added.length + ' accepted rows, ' + plan.issues.length + ' skipped rows'}</p>
      {plan.added.length > 0 && <ul>{plan.added.slice(0, 12).map(row =>
        <li key={row.row}>Row {row.row} Â· {row.unitTitle} / {row.topicTitle} Â· {row.text}</li>)}</ul>}
      {plan.issues.length > 0 && <details open><summary>Validation report</summary><ul>{plan.issues.map(issue =>
        <li key={issue.row}>Row {issue.row} Â· {issue.message}</li>)}</ul></details>}
      <button type="button" disabled={plan.book.content !== book.content || (!plan.description && !plan.added.length)} onClick={() => {
        if (replace && !window.confirm('Replace all draft content with this import?')) return;
        onApply(plan.content);
        setPlan(null);
      }}>{replace ? 'Apply replacement' : 'Append accepted content'}</button>
      {plan.book.content !== book.content && <p>The draft changed. Review the import again.</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
