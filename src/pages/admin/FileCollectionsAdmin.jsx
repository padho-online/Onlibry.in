import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collectionAdmin } from '../../services/fileCollectionsService';
import { parseCollectionImport } from '../../services/fileCollectionsImport';
import { requestAlgorithm } from '../../services/subscriptionService';

const empty = {
  name: '', slug: '', description: '', category: '', parent_id: '', mode: 'manual',
  include_ids: '', exclude_ids: '', include_tags: '', required_tags: '', exclude_tags: '',
  match_mode: 'all', access_filter: 'all', thumbnail: '', icon: '', accent: '',
  position: 0, published: false, featured: false, pinned: false, seo_title: '', seo_description: ''
};
const input = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900';
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50';
const slugify = value => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);

export default function FileCollectionsAdmin() {
  const [draft, setDraft] = useState(empty);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [listing, setListing] = useState(null);
  const [listError, setListError] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [importText, setImportText] = useState('');
  const [importFile, setImportFile] = useState(null);
  const [importRows, setImportRows] = useState(null);
  const [importReport, setImportReport] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [categories, setCategories] = useState(null);
  const [category, setCategory] = useState('');
  const [categoryName, setCategoryName] = useState('');

  useEffect(() => {
    let current = true;
    setListError('');
    collectionAdmin('?' + new URLSearchParams({ page, q: search })).then(value => {
      if (current) setListing(value);
    }).catch(reason => { if (current) setListError(reason.message); });
    return () => { current = false; };
  }, [page, refresh, search]);

  async function run(work) {
    setBusy(true);
    setError('');
    setMessage('');
    try { await work(); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  function update(key, value) {
    setPreview(null);
    setDraft(previous => ({
      ...previous, [key]: value,
      ...(key === 'name' && (!previous.slug || previous.slug === slugify(previous.name)) ? { slug: slugify(value) } : {})
    }));
  }
  function edit(id, duplicate = false) {
    run(async () => {
      const { collection, ...rules } = await collectionAdmin('/' + id);
      const next = { ...empty, ...collection };
      for (const key of ['published','featured','pinned']) next[key] = Boolean(next[key]);
      for (const [key, values] of Object.entries(rules)) next[key] = values.join(', ');
      if (duplicate) {
        delete next.id;
        delete next.revision;
        next.name += ' copy';
        next.slug = slugify(next.name);
        next.published = false;
      }
      setDraft(next);
      setPreview(null);
    });
  }
  function save(event) {
    event.preventDefault();
    run(async () => {
      const { id, revision } = await collectionAdmin('', { method: 'POST', body: draft });
      setDraft(previous => ({ ...previous, id, revision }));
      setMessage('Collection saved.');
      setRefresh(value => value + 1);
    });
  }
  function remove(collection) {
    if (!window.confirm(`Delete the collection "${collection.name}"?`)) return;
    run(async () => {
      await collectionAdmin('/' + collection.id + '?revision=' + encodeURIComponent(collection.revision), { method: 'DELETE' });
      if (draft.id === collection.id) { setDraft(empty); setPreview(null); }
      setMessage('Collection deleted.');
      setRefresh(value => value + 1);
    });
  }
  function bulkImport(commit) {
    run(async () => {
      const rows = commit ? importRows : await parseCollectionImport(importText,importFile);
      const result = await collectionAdmin('/bulk',{method:'POST',body:{rows,commit}});
      setImportRows(rows);
      setImportReport(result);
      if (result.saved) {
        setMessage(`Created ${result.saved} collections.`);
        setRefresh(value => value + 1);
      }
    });
  }

  function clearBulk() {
    setImportRows(null);
    setImportReport(null);
  }

  const text = (key, label, props = {}) => <label key={key} className="block space-y-1 text-sm">
    <span>{label}</span><input {...props} className={input} value={draft[key] ?? ''} onChange={event => update(key,event.target.value)} />
  </label>;
  const multiline = (key, label) => <label key={key} className="block space-y-1 text-sm">
    <span>{label}</span><textarea rows={2} className={input} value={draft[key]} onChange={event => update(key,event.target.value)} />
  </label>;
  const choice = (key, label, options) => <label className="block space-y-1 text-sm">
    <span>{label}</span><select className={input} value={draft[key]} onChange={event => update(key,event.target.value)}>
      {options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
    </select>
  </label>;

  return <section className="space-y-4 text-slate-900">
    <h1 className="text-2xl font-bold">FileCollectionsX</h1>
    <section className="space-y-3 rounded-xl border bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Collections</h2>
        <button className={button} onClick={() => { setDraft(empty); setPreview(null); setError(''); setMessage(''); }}>New collection</button>
      </div>
      <form className="flex gap-2" role="search" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); setPage(1); }}>
        <input type="search" aria-label="Search collections" value={query} onChange={event => setQuery(event.target.value)} className={input} />
        <button className={button}>Search</button>
      </form>
      {listError ? <p role="alert">{listError} <button className="underline" onClick={() => setRefresh(value => value + 1)}>Retry</button></p> :
        !listing ? <p role="status">Loading collections…</p> :
        !listing.collections.length ? <p className="text-sm text-slate-600">No collections found.</p> :
        <ul className="divide-y divide-slate-200">
          {listing.collections.map(collection => <li key={collection.id} className="flex flex-wrap justify-between gap-2 py-2">
            <div>
              <p className="font-semibold">{collection.name}</p>
              <p className="text-xs text-slate-600">{collection.published ? 'Published' : 'Draft'} · {collection.total} files · {collection.category || 'Uncategorized'}</p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              {Boolean(collection.published) && <Link to={'/files/collections/' + collection.slug} className="text-emerald-700">View</Link>}
              <button type="button" disabled={busy} onClick={() => edit(collection.id)}>Edit</button>
              <button type="button" disabled={busy} onClick={() => edit(collection.id, true)}>Duplicate</button>
              <button type="button" disabled={busy} onClick={() => remove(collection)} className="text-red-700">Delete</button>
            </div>
          </li>)}
        </ul>}
      {listing && (listing.next || page > 1) && <div className="flex gap-2 text-sm">
        <button className={button} disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <button className={button} disabled={!listing.next} onClick={() => setPage(value => value + 1)}>Next</button>
      </div>}
    </section>

    <form onSubmit={save} className="space-y-3 rounded-xl border bg-white p-3 sm:p-4">
      <h2 className="font-bold">{draft.id ? 'Edit collection' : 'Create a collection'}</h2>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        {text('name','Name',{ required:true,maxLength:140 })}
        {text('slug','URL slug',{ required:true,maxLength:120,pattern:'[a-z0-9]+(?:-[a-z0-9]+)*' })}
        {text('category','Category')}
        {text('parent_id','Parent collection ID')}
        {multiline('description','Description')}
        {choice('mode','Membership',[['manual','Manual'],['dynamic','Dynamic'],['hybrid','Hybrid']])}
        {draft.mode !== 'dynamic' && multiline('include_ids','Included file IDs')}
        {multiline('exclude_ids','Excluded file IDs')}
        {draft.mode !== 'manual' && <>
          {multiline('include_tags','Include tags')}
          {choice('match_mode','Include tags matching',[['all','All tags'],['any','Any tag']])}
          {multiline('required_tags','Required tags for course, subject, university, year or semester')}
        </>}
        {multiline('exclude_tags','Excluded tags')}
        {choice('access_filter','File access',[['all','All files'],['free','Free only'],['paid','Paid only']])}
        {text('thumbnail','Thumbnail URL',{type:'url'})}
        {text('position','Display order',{type:'number'})}
        {text('seo_title','SEO title')}
        {multiline('seo_description','SEO description')}
        <div className="flex flex-wrap gap-3 self-center text-sm">
          {[['published','Published'],['featured','Featured'],['pinned','Pinned']].map(([key,label]) =>
            <label key={key}><input type="checkbox" checked={draft[key]} onChange={event => update(key,event.target.checked)} /> {label}</label>)}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button className={button} type="button" disabled={busy} onClick={() => run(async () =>
          setPreview(await collectionAdmin('/preview',{method:'POST',body:draft})))}>
          Preview membership
        </button>
        <button type="submit" disabled={busy || !preview || Boolean(preview.invalid.length)} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Save collection</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
      {preview && <section className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
        <p>{preview.total} files · {preview.free} free · {preview.paid} paid · {preview.duplicates} duplicate IDs</p>
        {!!preview.invalid.length && <p role="alert" className="break-words text-red-700">Invalid IDs: {preview.invalid.join(', ')}</p>}
        {!!preview.hidden.length && <p className="break-words text-amber-800">Hidden or unavailable: {preview.hidden.map(file => file.name).join(', ')}</p>}
        {!!preview.files.length && <ul className="max-h-48 list-disc overflow-auto pl-5">
          {preview.files.map(file => <li key={file.id}>{file.name} · {file.price === null ? 'Price unavailable' : file.price === 0 ? 'Free' : `₹${file.price}`}</li>)}
        </ul>}
      </section>}
    </form>
    <section className="space-y-3 rounded-xl border bg-white p-3 sm:p-4">
      <h2 className="font-bold">Bulk collection creator</h2>
      <label className="block space-y-1 text-sm">
        <span>Upload XLSX, CSV, TSV or JSON</span>
        <input className={input} type="file" accept=".xlsx,.csv,.tsv,.json" onChange={event => {
          const file = event.target.files?.[0];
          clearBulk();
          if (file && file.size > 1024*1024) {
            event.target.value = '';
            setImportFile(null);
            setError('Use an import file smaller than 1 MB.');
          } else setImportFile(file || null);
        }} />
      </label>
      <label className="block space-y-1 text-sm">
        <span>Paste up to 10 rows from Google Sheets, CSV or JSON</span>
        <textarea rows={4} className={input} value={importText} disabled={Boolean(importFile)}
          placeholder="Collection Name,Category,Type,File IDs,Include Tags,Exclude Tags,Match Mode,Published"
          onChange={event => { setImportText(event.target.value); clearBulk(); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy || (!importFile && !importText.trim())} onClick={() => bulkImport(false)}>Validate import</button>
        <button className={button} disabled={busy || !importRows || !importReport || importReport.saved>0 || importReport.rows.some(row => row.error)}
          onClick={() => bulkImport(true)}>Create collections</button>
      </div>
      {importReport && <ul className="space-y-1 text-sm">{importReport.rows.map(row =>
        <li key={row.row} className={row.error ? 'text-red-800' : 'text-slate-800'}>
          Row {row.row} · {row.error || (importReport.saved ? row.slug : `${row.slug} · ${row.total} files · ${row.free} free · ${row.paid} paid · ${row.duplicates} duplicates · ${row.hidden} hidden`)}
        </li>)}</ul>}
    </section>
    <section className="space-y-3 rounded-xl border bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Categories</h2>
        <button className={button} disabled={busy} onClick={() => run(async () =>
          setCategories((await collectionAdmin('?view=categories')).categories))}>Load categories</button>
      </div>
      {categories?.length ? <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        run(async () => {
          const result = await collectionAdmin('/category',{method:'POST',body:{from:category,to:categoryName.trim()}});
          setCategories((await collectionAdmin('?view=categories')).categories);
          setCategory('');
          setCategoryName('');
          setPreview(null);
          setMessage(`Updated ${result.updated} collections.`);
          setRefresh(value => value + 1);
        });
      }}>
        <label className="space-y-1 text-sm"><span>Existing category</span>
          <select className={input} value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">Choose category</option>
            {categories.map(row => <option key={row.name} value={row.name}>{row.name} ({row.total})</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm"><span>New category name</span>
          <input className={input} value={categoryName} onChange={event => setCategoryName(event.target.value)} />
        </label>
        <button className={button} disabled={busy || !category || !categoryName.trim()}>Rename category</button>
      </form> : categories && <p className="text-sm text-slate-600">Set a category on any collection to add it here.</p>}
    </section>
    <section className="space-y-3 rounded-xl border bg-white p-3 sm:p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-bold">Collection activity</h2>
        <div className="flex items-center gap-3 text-sm">
          <Link to="/admin/algorithmx" className="font-medium text-emerald-700">Recommendation settings</Link>
          <button className={button} disabled={busy} onClick={() => run(async () => {
            const result = await requestAlgorithm('admin_collection_activity',{requireAuth:true});
            setAnalytics(result.rows);
          })}>Load last 30 days</button>
        </div>
      </div>
      {analytics && (analytics.length ? <ul className="grid max-h-72 gap-2 overflow-auto text-sm sm:grid-cols-2">
        {analytics.map(row => <li key={row.id+':'+row.event} className="rounded-lg bg-slate-50 p-2">
          <p className="break-all font-medium">{listing?.collections.find(collection => collection.id === row.id)?.name || row.id}</p>
          <p>{row.event.replaceAll('_',' ')} · {row.events} events · {row.visitors} visitors</p>
        </li>)}
      </ul> : <p className="text-sm text-slate-600">No collection activity in the last 30 days.</p>)}
    </section>
  </section>;
}
