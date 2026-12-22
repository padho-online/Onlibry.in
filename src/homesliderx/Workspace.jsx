import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import MediaLibrary from '../booksenginex/MediaLibrary';
import HomeEditorDialog from '../components/HomeEditorDialog';
import { useHomeEditorConfirmation } from '../components/useHomeEditorConfirmation';
import Studio, { TemplatePreview } from './Studio';
import SettingsPanel from './SettingsPanel';
import { Fields } from './Fields';
import { LinkPicker } from './Inspector';
import { checkSourceSize, download, exportHtml, importHtml } from './formats';
import { homeSlider, saveBannerDraft } from './client';
import { DEVICES, SCHEDULE_FIELDS, SLIDE_FIELDS, blankBanner, legacyToBanner, validateBanner, validateSettings } from './model';
import { builtInTemplates } from './templates';
import { labelFor } from './studio-tools';
import './studio.css';

const panels = ['Dashboard', 'Manage Slides', 'Visual Banner Studio', 'Template Library', 'Media Library', 'Brand Kit',
  'Slider Settings', 'Scheduling and Targeting', 'Analytics', 'Version History'];
const today = () => new Date().toISOString().slice(0, 10);
const emptyAnalytics = { rows: [] };

export default function Workspace({ legacy = [] }) {
  const { user } = useAuth();
  const [panel, setPanel] = useState('Dashboard');
  const [records, setRecords] = useState([]);
  const [library, setLibrary] = useState([]);
  const [active, setActive] = useState(null);
  const [banner, setBanner] = useState(null);
  const [history, setHistory] = useState({ past: [], future: [] });
  const [versions, setVersions] = useState([]);
  const [nextVersionPage, setNextVersionPage] = useState(null);
  const [config, setConfig] = useState(null);
  const [savedSettings, setSavedSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, notify] = useState('');
  const [saved, setSaved] = useState('');
  const [recovery, setRecovery] = useState(null);
  const [templateDevice, setTemplateDevice] = useState('desktop');
  const [filter, setFilter] = useState('');
  const [templateId, setTemplateId] = useState('starter-0');
  const [from, setFrom] = useState(() => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [analytics, setAnalytics] = useState(emptyAnalytics);
  const [clipboard, setClipboard] = useState([]);
  const [libraryDraft, setLibraryDraft] = useState(null);
  const [confirm, confirmation] = useHomeEditorConfirmation();
  const selected = useRef(null);
  const current = useRef(null);
  const baseline = useRef(null);
  const queue = useRef(Promise.resolve());
  const publishing = useRef(false);
  const drag = useRef(null);
  const root = useRef(null);
  const activeVersion = records.find(record => record.id === active);
  const templates = [...builtInTemplates(), ...library.filter(item => item.kind === 'template')];
  const selectedTemplate = templates.find(item => item.id === templateId) || templates[0];
  const api = useCallback((action, body, params) => homeSlider(action, { body, params, user }), [user]);
  const recoverKey = useCallback(id => 'homesliderx:draft:' + user.uid + ':' + id, [user]);

  async function loadRecords() {
    const data = await api('slides');
    setRecords(data.slides);
    setConfig(data);
    setSavedSettings(data.settings);
    return data.slides;
  }

  async function loadLibrary() {
    const data = await api('library');
    setLibrary(data.items);
  }

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.all([homeSlider('slides', { user, signal }), homeSlider('library', { user, signal })]).then(([data, items]) => {
      if (signal.aborted) return;
      setRecords(data.slides);
      setConfig(data);
      setSavedSettings(data.settings);
      setLibrary(items.items);
      setReady(true);
      notify('');
    }).catch(error => { if (!signal.aborted) notify(error.message); });
    return () => controller.abort();
  }, [user]);

  async function task(action) {
    setBusy(true);
    notify('');
    try { await action(); }
    catch (error) { notify(error.message); }
    finally { setBusy(false); }
  }

  function open(record, destination = 'Visual Banner Studio') {
    const key = recoverKey(record.id);
    let local;
    try { local = JSON.parse(localStorage.getItem(key)); } catch { /* Storage may be unavailable. */ }
    const snapshot = JSON.stringify(record.banner);
    selected.current = { id: record.id, revision: record.revision, savedDraft: snapshot };
    current.current = record.banner;
    baseline.current = snapshot;
    setActive(record.id);
    setBanner(record.banner);
    setHistory({ past: [], future: [] });
    setRecovery(local && JSON.stringify(local.banner) !== baseline.current ? local : null);
    setSaved('Draft loaded');
    setPanel(destination);
  }

  function change(value, remember = true) {
    if (!selected.current) return;
    const prior = current.current;
    if (remember) setHistory(previous => ({ past: [...previous.past.slice(-39), prior], future: [] }));
    current.current = value;
    setBanner(value);
    try { localStorage.setItem(recoverKey(selected.current.id), JSON.stringify({ revision: selected.current.revision, banner: value })); }
    catch { /* Server autosave still runs. */ }
    setSaved('Unsaved changes');
  }

  function undo() {
    if (!history.past.length) return;
    const value = history.past.at(-1);
    setHistory({ past: history.past.slice(0, -1), future: [current.current, ...history.future] });
    change(value, false);
  }

  function redo() {
    if (!history.future.length) return;
    setHistory({ past: [...history.past, current.current], future: history.future.slice(1) });
    change(history.future[0], false);
  }

  const save = useCallback(() => {
    if (!selected.current || !current.current) return Promise.resolve();
    const session = selected.current;
    const entry = current.current;
    const operation = queue.current.catch(() => {}).then(async () => {
      if (session !== selected.current || entry !== current.current) return;
      const checked = validateBanner(entry);
      if (JSON.stringify(entry) === baseline.current) return;
      const result = await saveBannerDraft(api, session, checked);
      session.revision = result.revision;
      session.savedDraft = JSON.stringify(checked);
      if (session !== selected.current) return;
      baseline.current = JSON.stringify(entry);
      setRecords(rows => rows.map(row => row.id === session.id ? { ...row, banner: checked, revision: result.revision } : row));
      if (entry === current.current) {
        try { localStorage.removeItem(recoverKey(session.id)); } catch { /* Storage is optional. */ }
        setSaved('Draft saved');
      }
    });
    queue.current = operation;
    return operation;
  }, [api, recoverKey]);

  useEffect(() => {
    if (!banner || recovery) return;
    const timeout = setTimeout(() => {
      if (publishing.current) return;
      const session = selected.current;
      const entry = current.current;
      save().catch(error => {
        if (session === selected.current && entry === current.current) setSaved('Autosave paused — ' + error.message);
      });
    }, 1600);
    return () => clearTimeout(timeout);
  }, [banner, recovery, save]);

  async function openSlide(record, destination) {
    if (active === record.id) { setPanel(destination || 'Visual Banner Studio'); return; }
    await task(async () => { await save(); open(record, destination); });
  }

  async function create(value = blankBanner(), legacyRow) {
    await save();
    const data = await api('create', { banner: value, ...(legacyRow ? {
      legacyId: String(legacyRow.id), position: Number(legacyRow.order) || 0
    } : {}) });
    setRecovery(null);
    open(data);
    await loadRecords();
  }

  async function publish() {
    if (!banner || publishing.current) return;
    publishing.current = true;
    try {
      await task(async () => {
        validateBanner(current.current, true);
        const entry = current.current;
        await save();
        if (entry !== current.current) throw new Error('The draft changed while saving. Review it and publish again.');
        const session = selected.current;
        const data = await api('publish', { revision: session.revision }, { id: session.id });
        session.revision = data.revision;
        await loadRecords();
        notify(data.scheduled ? 'Banner scheduled.' : 'Banner published.');
      });
    } finally { publishing.current = false; }
  }

  async function slideAction(action, row, extra = {}) {
    await task(async () => {
      if (row.id === active) await save();
      const revision = row.id === active ? selected.current.revision : row.revision;
      const result = await api(action, { revision, ...extra }, { id: row.id });
      const rows = await loadRecords();
      if (row.id === active && action === 'delete') {
        selected.current = current.current = null;
        setActive(null);
        setBanner(null);
        setPanel('Manage Slides');
      } else if (row.id === active) {
        selected.current.revision = result.revision;
        if (result.banner) open({ ...rows.find(item => item.id === row.id), banner: result.banner }, panel);
      }
      if (panel === 'Version History' && action !== 'delete') await loadHistory(row.id);
      notify(action === 'checkpoint' ? 'Version saved.' : action === 'rollback' ? 'Published version restored.' : 'Slide updated.');
    });
  }

  async function reorder(id, target) {
    if (!id || id === target) return;
    const ids = records.map(row => row.id);
    const from = ids.indexOf(id);
    const to = ids.indexOf(target);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    await task(async () => { await api('order', { ids }); await loadRecords(); });
  }

  async function loadHistory(id, cursor) {
    const data = await api('history', undefined, { id, ...cursor });
    setVersions(current => cursor ? [...current, ...data.versions] : data.versions);
    setNextVersionPage(data.next);
  }

  async function visit(next) {
    if (next === 'Version History' && active) await task(async () => {
      await loadHistory(active);
      setPanel(next);
    });
    else setPanel(next);
  }

  function saveLibrary(kind, value, existing, duplicate = false) {
    setLibraryDraft({
      kind, value, existing, duplicate, name: existing?.name || value.title,
      category: existing?.category || (kind === 'brand' ? 'Onlibry' : 'Custom')
    });
  }

  async function submitLibrary(event) {
    event.preventDefault();
    const { kind, value, existing, duplicate, name, category } = libraryDraft;
    if (!name.trim() || busy) return;
    await task(async () => {
      const result = await api('library-save', { kind, name: name.trim(), category, content: value,
        ...(!existing || duplicate ? {} : { id: existing.id, modifiedAt: existing.modified_at }) });
      setLibraryDraft(null);
      await loadLibrary();
      if (kind === 'template') setTemplateId(result.id);
    });
  }

  function saveBrand(elements) {
    const value = blankBanner('Onlibry group');
    value.layouts.desktop.elements = elements;
    saveLibrary('brand', value);
  }

  async function getAnalytics() {
    await task(async () => { setAnalytics(await api('analytics', undefined, { from, to })); });
  }

  function exportAnalytics() {
    const csvField = value => '"' + String(value ?? '').replace(/^[=+\-@\t\r]/, char => "'" + char).replaceAll('"', '""') + '"';
    const fields = ['slide_id', 'device', 'link_id', 'impressions', 'sessions', 'clicks'];
    download('homesliderx-analytics.csv', [fields.join(','), ...analytics.rows.map(row => fields.map(field => csvField(row[field])).join(','))].join('\r\n'), 'text/csv');
  }

  const convertibles = legacy.filter(card => !records.some(row => row.legacyId === String(card.id)));
  const managed = [...records, ...convertibles.map(card => ({ id: 'existing-' + card.id, card, position: Number(card.order) || 0 }))]
    .sort((a, b) => a.position - b.position);
  const summary = new Map();
  analytics.rows.forEach(row => {
    const old = summary.get(row.slide_id) || { impressions: 0, sessions: 0, clicks: 0 };
    old.impressions += row.impressions;
    old.sessions += row.sessions;
    old.clicks += row.clicks;
    summary.set(row.slide_id, old);
  });
  const displayTitle = id => records.find(record => record.id === id)?.banner.title || id;
  const slideStrip = records.length > 0 && <div className="hs-slide-strip" aria-label="Banner slide thumbnails">
    {records.map((record, index) => <div className="hs-slide-thumb" key={record.id} draggable
      onDragStart={() => { drag.current = record.id; }} onDragOver={event => event.preventDefault()}
      onDrop={event => { event.preventDefault(); reorder(drag.current, record.id); }}>
      <button type="button" aria-pressed={record.id === active} onClick={() => openSlide(record)} disabled={busy}>
        <TemplatePreview banner={record.banner} user={user} device="desktop" width={132} />
        <span>{record.banner.title}</span>
      </button>
      <div className="hs-actions">
        <button type="button" aria-label={'Move ' + record.banner.title + ' earlier'} disabled={busy || index === 0}
          onClick={() => reorder(record.id, records[index - 1].id)}>↑</button>
        <button type="button" aria-label={'Move ' + record.banner.title + ' later'} disabled={busy || index === records.length - 1}
          onClick={() => reorder(record.id, records[index + 1].id)}>↓</button>
      </div>
    </div>)}
  </div>;

  return <section ref={root} className="hs-workspace" aria-label="HomeSliderX V2.0">
    {confirmation}
    {libraryDraft && <HomeEditorDialog title={libraryDraft.kind === 'brand' ? 'Save brand asset' : 'Save template'}
      busy={busy} onClose={() => setLibraryDraft(null)}
      actions={<>
        <button type="button" disabled={busy} className="rounded-lg border" onClick={() => setLibraryDraft(null)}>Cancel</button>
        <button type="submit" form="hs-library-form" disabled={busy} className="rounded-lg bg-green-700 text-white">Save</button>
      </>}>
      <form id="hs-library-form" className="grid gap-3" onSubmit={submitLibrary}>
        <label>Name <input data-initial-focus required className="w-full rounded-lg border p-2" value={libraryDraft.name}
          onChange={event => setLibraryDraft({ ...libraryDraft, name: event.target.value })} /></label>
        <label>Category <input className="w-full rounded-lg border p-2" value={libraryDraft.category}
          onChange={event => setLibraryDraft({ ...libraryDraft, category: event.target.value })} /></label>
        {message && <p role="alert">{message}</p>}
      </form>
    </HomeEditorDialog>}
    <header className="hs-workspace-head">
      <h2>HomeSliderX V2.0</h2>
      <button className="hs-primary" type="button" disabled={busy || !ready} onClick={() => task(() => create())}>New banner</button>
    </header>
    <nav className="hs-workspace-nav" aria-label="HomeSliderX sections">{panels.map(item =>
      <button type="button" aria-current={panel === item ? 'page' : undefined} key={item} disabled={!ready} onClick={() => visit(item)}>{item}</button>)}</nav>
    {message && <p role="status" className="hs-status">{message}</p>}
    {!ready && <p>{message ? 'The workspace could not load.' : 'Loading the banner workspace…'} {message &&
      <button type="button" onClick={() => task(async () => { await Promise.all([loadRecords(), loadLibrary()]); setReady(true); })}>Retry</button>}</p>}
    {ready && panel === 'Dashboard' && <div className="hs-panel">
      <dl className="hs-totals">{[['Published', records.filter(row => row.status === 'published').length],
        ['Scheduled', records.filter(row => row.status === 'scheduled').length], ['Drafts', records.filter(row => row.status === 'draft').length],
        ['Existing cards', convertibles.length], ['Templates', templates.length]].map(([label, count]) =>
        <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
      <div className="hs-actions">
        <button type="button" onClick={() => setPanel('Manage Slides')}>Manage slides</button>
        <button type="button" onClick={() => setPanel('Template Library')}>Browse templates</button>
        <button type="button" onClick={() => setPanel('Analytics')}>View analytics</button>
      </div>
    </div>}
    {ready && panel === 'Manage Slides' && <div className="hs-panel">
      {slideStrip}
      {managed.map(row => row.card ? <article className="hs-record" key={row.id}><div><h3>{row.card.title}</h3>
        <small>{row.card.is_active ? 'Active existing banner' : 'Inactive existing banner'}</small></div>
        <button type="button" disabled={busy} onClick={() => task(() => create(legacyToBanner(row.card), row.card))}>Create editable draft</button>
      </article> : <article className="hs-record" key={row.id}>
        <div><h3>{row.banner.title}</h3><span>{labelFor(row.status)}{row.legacyId ? ' · Legacy replacement' : ''}</span></div>
        <div className="hs-actions">
          <button type="button" disabled={busy} onClick={() => openSlide(row)}>Edit</button>
          <button type="button" disabled={busy} onClick={() => task(() => create({ ...structuredClone(row.banner), title: (row.banner.title + ' copy').slice(0, 120) }))}>Duplicate</button>
          <button type="button" disabled={busy} onClick={() => openSlide(row, 'Scheduling and Targeting')}>Schedule</button>
          <button type="button" disabled={busy} onClick={() => slideAction('state', row, { state: ['inactive', 'archived'].includes(row.status) ? 'active' : 'inactive' })}>
            {['inactive', 'archived'].includes(row.status) ? 'Activate' : 'Deactivate'}</button>
          <button type="button" disabled={busy || row.status === 'archived'} onClick={() => {
            confirm('Archive banner', 'Remove this banner from the carousel?', () => slideAction('state', row, { state: 'archived' }));
          }}>Archive</button>
          {['draft', 'inactive', 'archived'].includes(row.status) && !row.liveVersion && <button type="button" disabled={busy} onClick={() => {
            confirm('Delete draft', 'Delete this unpublished draft? Drafts with version history are preserved.', () => slideAction('delete', row));
          }}>Delete draft</button>}
        </div>
      </article>)}
      {!managed.length && <p>Create a banner or start with a template.</p>}
    </div>}
    {ready && banner && <div hidden={panel !== 'Visual Banner Studio'}>
      <p className="hs-save-state" role="status">{saved}</p>
      {recovery && <div className="hs-recovery">
        <span>{recovery.revision === activeVersion?.revision ? 'An unsaved local draft is available.' : 'A local draft from an older revision is available. Inspect it before publishing.'}</span>
        <button type="button" onClick={() => { change(recovery.banner); setRecovery(null); }}>Recover local draft</button>
        <button type="button" onClick={() => {
          try { localStorage.removeItem(recoverKey(active)); } catch { /* Storage is optional. */ }
          setRecovery(null);
        }}>Discard recovery</button>
      </div>}
      <Studio key={active} user={user} banner={banner} settings={config.settings} change={change} clipboard={clipboard} setClipboard={setClipboard} notify={notify} library={library}
        openTemplates={() => setPanel('Template Library')} saveBrand={saveBrand}
        toolbar={{ busy, save: () => task(save), undo, redo, canUndo: history.past.length > 0, canRedo: history.future.length > 0, publish }} />
      {slideStrip}
    </div>}
    {ready && panel === 'Visual Banner Studio' && !banner &&
      <div className="hs-panel"><button type="button" onClick={() => setPanel('Manage Slides')}>Choose a slide</button></div>}
    {ready && panel === 'Template Library' && <div className="hs-panel hs-template-library">
      <div>
        <label>Filter templates <input value={filter} onChange={event => setFilter(event.target.value)} /></label>
        <div className="hs-template-list">{templates.filter(item => (item.name + item.category).toLowerCase().includes(filter.toLowerCase()))
          .map(item => <button type="button" aria-pressed={selectedTemplate.id === item.id} key={item.id} onClick={() => setTemplateId(item.id)}>
            {item.name}<small>{item.category}</small></button>)}</div>
      </div>
      <div>
        <h3>{selectedTemplate.name}</h3>
        <div className="hs-actions">{Object.keys(DEVICES).map(device =>
          <button type="button" key={device} aria-pressed={templateDevice === device} onClick={() => setTemplateDevice(device)}>{labelFor(device)}</button>)}</div>
        <TemplatePreview banner={selectedTemplate.content} device={templateDevice} width={templateDevice === 'mobile' ? 340 : 720} user={user} />
        <div className="hs-actions">
          <button type="button" disabled={busy} onClick={() => task(() => create(structuredClone(selectedTemplate.content)))}>Use as new banner</button>
          <button type="button" disabled={!banner || busy} onClick={() => confirm('Apply template', 'Replace the editable design on this slide? You can undo this change.', () => {
            const value = structuredClone(selectedTemplate.content);
            change({ ...value, title: banner.title, schedule: banner.schedule });
            setPanel('Visual Banner Studio');
          })}>Apply to current draft</button>
          <button type="button" disabled={!banner || busy} onClick={() => saveLibrary('template', banner)}>Save current draft as template</button>
          <button type="button" disabled={busy} onClick={() => saveLibrary('template', selectedTemplate.content, selectedTemplate, true)}>Duplicate template</button>
          {selectedTemplate.modified_at && <>
            <button type="button" disabled={busy} onClick={() => saveLibrary('template', selectedTemplate.content, selectedTemplate)}>Rename / categorize</button>
            <button type="button" disabled={busy} onClick={() => {
              confirm('Delete template', 'Existing banners will keep their copied designs.', () => task(async () => {
                await api('library-delete', { modifiedAt: selectedTemplate.modified_at }, { id: selectedTemplate.id });
                await loadLibrary();
              }));
            }}>Delete template</button>
          </>}
          <button type="button" onClick={() => download('banner-template.json', JSON.stringify(selectedTemplate.content, null, 2), 'application/json')}>Export JSON</button>
          <button type="button" onClick={() => download('banner-template.html', exportHtml(selectedTemplate.content), 'text/html')}>Export HTML</button>
          <label className="hs-file">Import template<input type="file" accept=".json,.html" onChange={async event => {
            const file = event.currentTarget.files[0];
            if (!file) return;
            try {
              const html = /\.html$/i.test(file.name);
              checkSourceSize(file.size, html ? 'HTML' : 'JSON');
              const text = await file.text();
              const value = html ? importHtml(text) : validateBanner(JSON.parse(text));
              await saveLibrary('template', value);
            } catch (error) { notify(error.message); }
          }} /></label>
        </div>
      </div>
    </div>}
    {ready && panel === 'Media Library' && <div className="hs-panel"><MediaLibrary user={user} allowRetire={false} /></div>}
    {ready && panel === 'Brand Kit' && <div className="hs-panel">
      <div className="hs-brand-header"><img src="/favicon.png" alt="Official Onlibry logo" width={58} height={58} />
        <div><h3>Onlibry brand assets</h3><button type="button" onClick={() => setPanel('Visual Banner Studio')}>Open studio to insert assets</button></div></div>
      {library.filter(item => item.kind === 'brand').map(item => <article className="hs-record" key={item.id}>
        <div><h3>{item.name}</h3><small>{item.category}</small></div>
        <div className="hs-actions">
          <button type="button" disabled={busy} onClick={() => saveLibrary('brand', item.content, item)}>Rename / categorize</button>
          <button type="button" disabled={busy} onClick={() => {
            confirm('Delete brand asset', 'Remove this reusable brand asset?', () => task(async () => {
              await api('library-delete', { modifiedAt: item.modified_at }, { id: item.id });
              await loadLibrary();
            }));
          }}>Delete brand asset</button>
        </div>
      </article>)}
    </div>}
    {ready && panel === 'Slider Settings' && config && <div className="hs-panel hs-settings-panel">
      <h3>Slider settings</h3>
      <SettingsPanel settings={config.settings} saved={savedSettings || config.settings} banner={banner} user={user} busy={busy}
        onChange={values => setConfig(current => current ? { ...current, settings: { ...current.settings, ...values } } : current)}
        onSave={() => task(async () => {
          const settings = validateSettings(config.settings);
          const result = await api('settings', { revision: config.settingsRevision, settings });
          setConfig(current => current ? { ...current, settings, settingsRevision: result.revision } : current);
          setSavedSettings(settings);
          notify('Slider settings saved.');
        })}
        onReload={() => task(async () => {
          await loadRecords();
          notify('Last saved slider settings restored.');
        })}
        notify={notify} />
    </div>}
    {ready && panel === 'Scheduling and Targeting' && <div className="hs-panel">
      {banner ? <>
        <h3>{banner.title}</h3>
        <p>Enter publishing dates in ISO format with an offset. Daily display times use the selected timezone.</p>
        <Fields fields={SCHEDULE_FIELDS} data={banner.schedule} onChange={(key, value) =>
          change({ ...banner, schedule: { ...banner.schedule, [key]: value } })} />
        <fieldset className="hs-actions"><legend>Eligible devices</legend>{[...Object.keys(DEVICES), 'custom'].map(device =>
          <label key={device}><input type="checkbox" checked={banner.schedule.devices.includes(device)} onChange={event =>
            change({ ...banner, schedule: { ...banner.schedule, devices: event.target.checked
              ? [...banner.schedule.devices, device] : banner.schedule.devices.filter(item => item !== device) } })} /> {labelFor(device)}</label>)}
          <small>Leave all devices clear for unrestricted display.</small>
        </fieldset>
        <h3>Slide playback and banner link</h3>
        <p>Mobile height overrides the global target for this slide. Enter 0 to inherit.</p>
        <Fields fields={SLIDE_FIELDS} data={banner.slide} onChange={(key, value) => change({ ...banner, slide: { ...banner.slide, [key]: value } })} />
        <LinkPicker onPick={href => change({ ...banner, slide: { ...banner.slide, href } })} />
        <div className="hs-actions">
          <button type="button" disabled={busy} onClick={() => task(save)}>Save draft</button>
          <button className="hs-primary" type="button" disabled={busy} onClick={publish}>Publish / schedule</button>
          <span role="status">{saved}</span>
        </div>
      </> : <button type="button" onClick={() => setPanel('Manage Slides')}>Choose a slide</button>}
    </div>}
    {ready && panel === 'Version History' && <div className="hs-panel">
      {activeVersion ? <>
        <h3>{banner.title}</h3>
        <button type="button" disabled={busy} onClick={() => slideAction('checkpoint', activeVersion)}>Save current version</button>
        {versions.map(version => <article className="hs-record" key={version.id}>
          <div><time dateTime={new Date(version.created_at).toISOString()}>{new Date(version.created_at).toLocaleString()}</time>
            {activeVersion.liveVersion === version.id && <span> · Published</span>}</div>
          <div className="hs-actions">
            <button type="button" disabled={busy} onClick={() => slideAction('restore', activeVersion, { version: version.id })}>Restore to draft</button>
            <button type="button" disabled={busy} onClick={() => {
              confirm('Publish this version', 'Replace the live banner immediately and clear its start and expiry dates?',
                () => slideAction('rollback', activeVersion, { version: version.id }));
            }}>Publish this version</button>
          </div>
        </article>)}
        {nextVersionPage && <button type="button" disabled={busy} onClick={() => task(() => loadHistory(active, nextVersionPage))}>Older versions</button>}
        {!versions.length && <p>No versions saved yet.</p>}
      </> : <button type="button" onClick={() => setPanel('Manage Slides')}>Choose a slide</button>}
    </div>}
    {ready && panel === 'Analytics' && <div className="hs-panel">
      <div className="hs-actions">
        <label>From <input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
        <label>Through <input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
        <button type="button" disabled={busy} onClick={getAnalytics}>Load analytics</button>
        <button type="button" disabled={!analytics.rows.length} onClick={exportAnalytics}>Export CSV</button>
        <button type="button" disabled={busy} onClick={() => {
          confirm('Reset analytics', 'Permanently reset all HomeSliderX analytics?', () => task(async () => {
            await api('analytics-reset', { confirm: 'reset' });
            setAnalytics(emptyAnalytics);
          }));
        }}>Reset analytics</button>
      </div>
      <p>Dates use UTC. Unique impressions estimate first views per tab session and device category.</p>
      {analytics.truncated && <p>Results exceeded 2,000 combinations. Narrow the date range for a complete export.</p>}
      <div className="hs-table-wrap"><table><caption>Banner performance by total clicks</caption>
        <thead><tr>{['Banner', 'Impressions', 'Unique impressions', 'Clicks', 'CTR'].map(key => <th key={key}>{key}</th>)}</tr></thead>
        <tbody>{[...summary].sort((a, b) => b[1].clicks - a[1].clicks).map(([id, row]) => <tr key={id}>
          <td>{displayTitle(id)}</td><td>{row.impressions}</td><td>{row.sessions}</td><td>{row.clicks}</td>
          <td>{row.impressions ? (100 * row.clicks / row.impressions).toFixed(1) + '%' : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="hs-table-wrap"><table><caption>Device and link breakdown</caption>
        <thead><tr>{['Banner', 'Device', 'Element ID', 'Impressions', 'Unique impressions', 'Clicks'].map(key => <th key={key}>{key}</th>)}</tr></thead>
        <tbody>{analytics.rows.map(row => <tr key={[row.slide_id, row.device, row.link_id].join(':')}>
          <td>{displayTitle(row.slide_id)}</td><td>{row.device}</td><td>{row.link_id || '—'}</td><td>{row.impressions}</td><td>{row.sessions}</td><td>{row.clicks}</td>
        </tr>)}</tbody>
      </table></div>
      {!analytics.rows.length && <p>{analytics.from ? 'No recorded events for this range.' : 'Load a date range to view recorded events.'}</p>}
    </div>}
  </section>;
}
