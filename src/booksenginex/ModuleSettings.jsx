import React, { useEffect, useState } from 'react';
import { moduleChoices, moduleDefaults, moduleRanges } from '../../booksenginex/settings.mjs';
import { builtins } from '../../booksenginex/templates.mjs';
import { pdfTemplates } from '../../booksenginex/pdf-templates.mjs';
import { requestBooks } from './client';

const labels = {
  templateId: 'Starting template', theme: 'Reader theme', font: 'Text size', width: 'Reading width',
  spacing: 'Line spacing', readingAccess: 'Reading access', paper: 'PDF paper', pdfTemplate: 'PDF template',
  allowAds: 'Allow book ads where eligible', publicPreview: 'Publish the authored sample',
  includePdf: 'Include PDF with individual purchases', freeOffline: 'Allow offline copies of free books',
  mediaUploadKiB: 'Maximum media upload (KiB)', pdfAttempts: 'PDF render attempts',
  syncDelayMs: 'Progress sync delay (ms)', versionRetention: 'Published versions to keep (0 keeps all)',
};
const readerFields = ['theme', 'font', 'width', 'spacing', 'allowAds', 'publicPreview', 'syncDelayMs'];

function choiceLabel(field, option) {
  if (field === 'templateId') return builtins.find(template => template.id === option)?.name ?? 'Empty book';
  if (field === 'pdfTemplate') return pdfTemplates[option].label;
  return option.replace(/^./, letter => letter.toUpperCase());
}

function SettingsFields({ fields, values, change }) {
  return fields.map(field => {
    const value = values[field] ?? moduleDefaults[field];
    const range = moduleRanges[field];
    if (moduleChoices[field]) return <label key={field}>{labels[field]}
      <select value={value} onChange={event => change(field, event.target.value)}>
        {moduleChoices[field].map(option => <option key={option} value={option}>{choiceLabel(field, option)}</option>)}
      </select>
    </label>;
    if (range) return <label key={field}>{labels[field]}
      <input type="number" required min={range[0]} max={range[1]} step="1" value={value}
        onChange={event => change(field, event.target.value === '' ? '' : event.target.valueAsNumber)} />
    </label>;
    return <label key={field} className="books-check">
      <input type="checkbox" checked={value} onChange={event => change(field, event.target.checked)} /> {labels[field]}
    </label>;
  });
}

export function BookReaderDefaults({ content, change }) {
  const settings = content.settings ?? {};
  return <details>
    <summary>Reader and preview settings</summary>
    <div className="books-form">
      <SettingsFields fields={readerFields} values={settings}
        change={(field, value) => change({ ...content, settings: { ...settings, [field]: value } })} />
    </div>
  </details>;
}

export default function ModuleSettings({ user }) {
  const [record, setRecord] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    requestBooks('module-settings', { user, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setRecord(result);
    }).catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [user, reload]);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setRecord(await requestBooks('module-settings-save', { user, body: record }));
      setNotice('Books settings saved');
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  function change(field, value) {
    setNotice('');
    setRecord(current => ({ ...current, settings: { ...current.settings, [field]: value,
      ...(field === 'readingAccess' && value === 'restricted' ? { freeOffline: false } : {}) } }));
  }
  return <section>
    <h2>Books settings</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {record ? <form className="books-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>New book defaults</legend>
        <div className="books-form">
          <SettingsFields fields={['templateId', ...readerFields, 'readingAccess', 'includePdf',
            ...(record.settings.readingAccess === 'free' ? ['freeOffline'] : []), 'paper', 'pdfTemplate']}
            values={record.settings} change={change} />
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Service limits</legend>
        <div className="books-form"><SettingsFields fields={['mediaUploadKiB', 'pdfAttempts', 'versionRetention']} values={record.settings} change={change} /></div>
      </fieldset>
      <div className="books-actions">
        <button disabled={busy}>Save Books settings</button>
        <button type="button" disabled={busy} onClick={() => setReload(value => value + 1)}>Reload saved settings</button>
      </div>
    </form> : error ? <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button> : <p role="status">Loading Books settings…</p>}
  </section>;
}
