import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { answerBlockTypes, blockTypes, bookMetadataFields, bookTypes, linkTypes, listTypes, maxAnswerBlocks, newId, questionTypes, validateBook } from '../../booksenginex/content.mjs';
import { pdfTemplates, pdfVariables } from '../../booksenginex/pdf-templates.mjs';
import { duplicateBookNode } from '../../booksenginex/templates.mjs';
import BulkImport from './BulkImport';
import BookLinksEditor from './BookLinksEditor';
import MediaLibrary from './MediaLibrary';
import ModuleSettings, { BookReaderDefaults } from './ModuleSettings';
import BookAnalytics from './BookAnalytics';
import { BookContents } from './PublicBooks';
import { requestBooks } from './client';
import { contentToHtml, htmlToContent } from './html';

const root = '/admin/books';
const labels = value => value.replaceAll('-', ' ');
const fields = ({ title, slug, description, category, content, sample_text, metadata }) =>
  ({ title, slug, description, category, content, sample_text, metadata });
const splitTags = value => value.split(',').map(tag => tag.trim()).filter(Boolean);

function PdfSettings({ content, change }) {
  const settings = content.settings ?? {};
  const set = (key, value) => change({ ...content, settings: { ...settings, [key]: value } });
  return <details>
    <summary>PDF settings</summary>
    <div className="books-form">
      <label>PDF template<select value={settings.pdfTemplate ?? 'textbook'} onChange={event => set('pdfTemplate', event.target.value)}>
        {Object.entries(pdfTemplates).map(([key, template]) => <option key={key} value={key}>{template.label}</option>)}
      </select></label>
      <label>PDF paper<select value={settings.paper ?? 'A4'} onChange={event => set('paper', event.target.value)}>
        <option>A4</option><option>Letter</option>
      </select></label>
      <label>PDF orientation<select value={settings.orientation ?? 'portrait'} onChange={event => set('orientation', event.target.value)}>
        <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
      </select></label>
      <label className="books-check"><input type="checkbox" checked={settings.pageNumbers !== false}
        onChange={event => set('pageNumbers', event.target.checked)} /> PDF page numbers</label>
      <label>PDF header<input maxLength={240} value={settings.pdfHeader ?? '{{title}}'} onChange={event => set('pdfHeader', event.target.value)} /></label>
      <label>PDF footer<input maxLength={240} value={settings.pdfFooter ?? (settings.pageNumbers === false ? '' : '{{page}} / {{pages}}')}
        onChange={event => set('pdfFooter', event.target.value)} /></label>
      <p>{pdfVariables.map(variable => '{{' + variable + '}}').join(', ')}</p>
    </div>
  </details>;
}

function BookCommerce({ book, onSave, disabled }) {
  const [readingAccess, setReadingAccess] = useState(book.reading_access ?? 'free');
  const [price, setPrice] = useState(String((book.sale_price_paise || 0) / 100));
  const [permissions, setPermissions] = useState(book.purchase_permissions ?? 1);
  const [freeOffline, setFreeOffline] = useState(book.free_offline === 1);
  return <details>
    <summary>Book access and price</summary>
    <div className="books-form">
      <p>Book ID <code>{book.id}</code></p>
      <label>Reading access <select value={readingAccess} onChange={event => setReadingAccess(event.target.value)}>
        <option value="free">Free</option><option value="restricted">SubscriptionX or purchase</option>
      </select></label>
      {readingAccess === 'free' && <label className="books-check"><input type="checkbox" checked={freeOffline}
        onChange={event => setFreeOffline(event.target.checked)} /> Allow offline copies of this free book</label>}
      {readingAccess === 'restricted' && <>
        <label>Individual price (₹) <input type="number" min="0" max="100000" step="0.01" value={price}
          onChange={event => setPrice(event.target.value)} /></label>
        <p>A zero price limits access to SubscriptionX grants.</p>
        <label className="books-check"><input type="checkbox" checked={Boolean(permissions & 2)}
          onChange={() => setPermissions(value => value ^ 2)} /> Include PDF downloads with individual purchases</label>
        <label className="books-check"><input type="checkbox" checked={Boolean(permissions & 4)}
          onChange={() => setPermissions(value => value ^ 4)} /> Include offline access with individual purchases</label>
      </>}
      <button type="button" disabled={disabled || (readingAccess === 'restricted' && !/^\d+(\.\d{1,2})?$/.test(price))}
        onClick={() => onSave({ readingAccess, pricePaise: readingAccess === 'free' ? 0 : Math.round(Number(price) * 100), permissions,
          freeOffline: readingAccess === 'free' && freeOffline })}>
        Save book access
      </button>
      {disabled && <p>Save your draft edits before changing access.</p>}
    </div>
  </details>;
}

function MetadataList({ label, values, onChange }) {
  const stored = (values ?? []).join(', ');
  const [text, setText] = useState(stored);
  useEffect(() => setText(previous => splitTags(previous).join(', ') === stored ? previous : stored), [stored]);
  return <label>{label}<input value={text} maxLength={1640} onChange={event => {
    setText(event.target.value);
    onChange(splitTags(event.target.value));
  }} /></label>;
}

function Metadata({ value, change, user, creating = false }) {
  const metadata = value.metadata ?? {};
  const set = (key, next) => change('metadata', { ...metadata, [key]: next });
  const clear = key => {
    const next = { ...metadata };
    delete next[key];
    change('metadata', next);
  };
  return <>
    <label>Title<input required maxLength={180} value={value.title} onChange={event => change('title', event.target.value)} /></label>
    <label>Slug<input required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={!creating} value={value.slug} onChange={event => change('slug', event.target.value)} /></label>
    <label>Category<input maxLength={120} value={value.category} onChange={event => change('category', event.target.value)} /></label>
    <label>Description<textarea maxLength={3000} value={value.description} onChange={event => change('description', event.target.value)} /></label>
    <label>Public sample<textarea maxLength={1800} value={value.sample_text ?? ''} onChange={event => change('sample_text', event.target.value)} /></label>
    <details>
      <summary>Publication metadata</summary>
      <div className="books-form">
        {Object.entries(bookMetadataFields).map(([key, [label, limit]]) =>
          <label key={key}>{label}<input maxLength={limit} value={metadata[key] ?? ''} onChange={event => set(key, event.target.value)} /></label>)}
        <label>Publication year<input type="number" min="1000" max="9999" step="1" value={metadata.year ?? ''} onChange={event => {
          if (event.target.value) set('year', Number(event.target.value));
          else clear('year');
        }} /></label>
        <label>Publication date<input type="date" value={metadata.publicationDate ?? ''} onChange={event => {
          if (event.target.value) set('publicationDate', event.target.value);
          else clear('publicationDate');
        }} /></label>
        <MetadataList label="Tags (comma separated)" values={metadata.tags} onChange={next => set('tags', next)} />
        <MetadataList label="Keywords (comma separated)" values={metadata.keywords} onChange={next => set('keywords', next)} />
        <p>The published cover is visible to everyone, including for restricted books.</p>
        {metadata.coverAssetId && <button type="button" onClick={() => clear('coverAssetId')}>Remove cover image</button>}
        {user && <MediaPicker user={user} label="Choose a public cover image" select={asset => set('coverAssetId', asset.id)} />}
      </div>
    </details>
  </>;
}

function EditorList({ items, change, make, label, render, limit }) {
  const dragging = useRef(null);
  function move(from, to) {
    const updated = [...items];
    updated.splice(to, 0, updated.splice(from, 1)[0]);
    change(updated);
  }
  return <>
    {items.map((item, index) => <fieldset key={item.id} onDragOver={event => {
      if (dragging.current !== null) { event.preventDefault(); event.stopPropagation(); }
    }} onDrop={event => {
      if (dragging.current === null) return;
      event.preventDefault();
      event.stopPropagation();
      move(dragging.current, index);
      dragging.current = null;
    }}>
      <legend>{label} {index + 1}</legend>
      {render(item, replacement => change(items.map(row => row.id === item.id ? replacement : row)))}
      <div className="books-actions">
        <span draggable onDragStart={event => {
          event.stopPropagation();
          dragging.current = index;
          event.dataTransfer.setData('text/plain', item.id);
          event.dataTransfer.effectAllowed = 'move';
        }} onDragEnd={() => { dragging.current = null; }} className="books-drag">Drag to reorder</span>
        <button type="button" disabled={!index} onClick={() => move(index, index - 1)}>Move up</button>
        <button type="button" disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>Move down</button>
        <button type="button" disabled={items.length >= (limit ?? Infinity)} onClick={() => {
          const updated = [...items];
          updated.splice(index + 1, 0, duplicateBookNode(item));
          change(updated);
        }}>Duplicate {label.toLowerCase()}</button>
        <button type="button" onClick={() => {
          if (window.confirm('Remove this ' + label.toLowerCase() + ' from the draft?')) change(items.filter(row => row.id !== item.id));
        }}>Remove {label.toLowerCase()}</button>
      </div>
    </fieldset>)}
    <button type="button" disabled={items.length >= (limit ?? Infinity)}
      onClick={() => change([...items, { id: newId(), ...make() }])}>Add {label.toLowerCase()}</button>
  </>;
}

function BlockEditor({ block, update, user, answerPart = false }) {
  const textInput = useRef(null);
  const changed = (key, value) => update({ ...block, [key]: value });
  const fields = { image: 'Image description', svg: 'SVG markup', equation: 'Display TeX',
    'inline-equation': 'Inline TeX', table: 'Table caption', html: 'Safe HTML', 'rich-text': 'Formatted text source' };
  const width = block.rows?.[0]?.length || 0;
  function format(tag) {
    const input = textInput.current;
    const { value, selectionStart: start, selectionEnd: end } = input;
    const selected = value.slice(start, end).replace(/[<>&]/g, character =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[character]);
    changed('text', value.slice(0, start) + '<' + tag + '>' + selected + '</' + tag + '>' + value.slice(end));
    input.focus();
  }
  return <>
    <label>Block type<select value={block.type} onChange={event => {
      const type = event.target.value;
      if (type === block.type) return;
      update({ id: block.id, type, text: block.text,
        ...(questionTypes.includes(type) ? { answer: block.answer ?? '', ...(block.answerBlocks ? { answerBlocks: block.answerBlocks } : {}) } : {}),
        ...(type === 'mcq' ? { options: ['', ''], correct: 0 } : {}),
        ...(linkTypes.includes(type) ? { url: block.url ?? '' } : {}),
        ...(listTypes.includes(type) ? { items: block.items ?? [''] } : {}),
        ...(type === 'table' ? { rows: [['', ''], ['', '']] } : {}),
      });
    }}>{(answerPart ? answerBlockTypes : blockTypes).filter(type => type !== 'managed-image' || block.type === type)
      .map(type => <option key={type} value={type}>{labels(type)}</option>)}</select></label>
    {block.type === 'rich-text' && <div className="books-actions">
      <button type="button" onClick={() => format('strong')}>Bold selection</button>
      <button type="button" onClick={() => format('em')}>Italicize selection</button>
      <button type="button" onClick={() => format('sup')}>Superscript selection</button>
      <button type="button" onClick={() => format('sub')}>Subscript selection</button>
    </div>}
    {block.type !== 'separator' && <label>{fields[block.type] || (block.items ? 'List heading' : 'Text')}
      <textarea ref={textInput} value={block.text} onChange={event => changed('text', event.target.value)} /></label>}
    {block.type === 'managed-image' && <>
      <label>Caption<input value={block.caption || ''} onChange={event => changed('caption', event.target.value)} /></label>
      <label>Image alignment<select value={block.alignment || 'center'} onChange={event => changed('alignment', event.target.value)}>
        {['left','center','right'].map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Image size<select value={block.size || 'full'} onChange={event => changed('size', event.target.value)}>
        {['small','medium','full'].map(value => <option key={value}>{value}</option>)}</select></label>
    </>}
    {linkTypes.includes(block.type) && <label>{block.type === 'internal-link' ? 'Site path' : 'HTTPS URL'}
      <input value={block.url} onChange={event => changed('url', event.target.value)} /></label>}
    {block.items && <>
      {block.items.map((item, index) => <div className="books-actions" key={index}>
        <label>List item {index + 1}<input value={item} onChange={event =>
          changed('items', block.items.map((value, i) => i === index ? event.target.value : value))} /></label>
        <button type="button" onClick={() => changed('items', block.items.filter((_, i) => i !== index))}>Remove item {index + 1}</button>
      </div>)}
      <button type="button" disabled={block.items.length >= 100} onClick={() => changed('items', [...block.items, ''])}>Add list item</button>
    </>}
    {block.rows && <>
      <div className="books-table">
        <table><tbody>{block.rows.map((row, i) => <tr key={i}>
          {row.map((cell, j) => <td key={j}><input aria-label={(i === 0 ? 'Header' : 'Row ' + i) + ', column ' + (j + 1)}
            value={cell} onChange={event => changed('rows', block.rows.map((cells, r) => r === i ?
              cells.map((value, c) => c === j ? event.target.value : value) : cells))} /></td>)}
          {i > 0 && <td><button type="button" onClick={() => changed('rows', block.rows.filter((_, r) => r !== i))}>Remove row {i}</button></td>}
        </tr>)}</tbody></table>
      </div>
      <div className="books-actions">
        <button type="button" disabled={block.rows.length >= 100} onClick={() => changed('rows', width ? [...block.rows, Array(width).fill('')] : [['']])}>Add table row</button>
        <button type="button" disabled={!width || width >= 20} onClick={() => changed('rows', block.rows.map(row => [...row, '']))}>Add table column</button>
        <button type="button" disabled={width < 2} onClick={() => changed('rows', block.rows.map(row => row.slice(0, -1)))}>Remove last column</button>
      </div>
    </>}
    {block.options?.map((option, index) => <label key={index}>Choice {index + 1}<input value={option} onChange={event =>
      update({ ...block, options: block.options.map((item, i) => index === i ? event.target.value : item) })} /></label>)}
    {block.options && <>
      <label>Correct choice<select value={block.correct} onChange={event => update({ ...block, correct: Number(event.target.value) })}>
        {block.options.map((_, index) => <option key={index} value={index}>{index + 1}</option>)}
      </select></label>
      <button type="button" disabled={block.options.length >= 8} onClick={() => update({ ...block, options: [...block.options, ''] })}>Add choice</button>
    </>}
    {questionTypes.includes(block.type) && <>
      <label>Answer or explanation<textarea value={block.answer ?? ''} onChange={event => changed('answer', event.target.value)} /></label>
      <details>
        <summary>Rich answer blocks</summary>
        <EditorList items={block.answerBlocks ?? []} change={parts => changed('answerBlocks', parts)} label="Answer block" limit={maxAnswerBlocks}
          make={() => ({ type: 'paragraph', text: '' })}
          render={(part, updatePart) => <BlockEditor block={part} update={updatePart} answerPart />} />
        {user && (block.answerBlocks?.length ?? 0) < maxAnswerBlocks && <MediaPicker user={user} select={asset =>
          changed('answerBlocks', [...(block.answerBlocks ?? []), { id: newId(), type: 'managed-image', assetId: asset.id, text: asset.name }])} />}
      </details>
    </>}
  </>;
}

function MediaPicker({ user, select, label = 'Add an uploaded image' }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open && <MediaLibrary user={user} select={select} />}
  </details>;
}

export function Structure({ content, change, user }) {
  function moveTopic(from, topic, to) {
    change({ ...content, units: content.units.map(unit => {
      if (unit.id === from) return { ...unit, topics: unit.topics.filter(item => item.id !== topic.id) };
      if (unit.id === to) return { ...unit, topics: [...unit.topics, topic] };
      return unit;
    }) });
  }
  function moveBlock(from, block, to) {
    change({ ...content, units: content.units.map(unit => ({ ...unit, topics: unit.topics.map(topic => {
      if (topic.id === from) return { ...topic, blocks: topic.blocks.filter(item => item.id !== block.id) };
      if (topic.id === to) return { ...topic, blocks: [...topic.blocks, block] };
      return topic;
    }) })) });
  }
  const topics = content.units.flatMap(unit => unit.topics.map(topic => ({ unit, topic })));
  return <>
    <label>Book type<select value={content.bookType} onChange={event => change({ ...content, bookType: event.target.value })}>
      {bookTypes.map(type => <option key={type} value={type}>{labels(type)}</option>)}
    </select></label>
    <EditorList items={content.units} change={units => change({ ...content, units })} label="Unit" limit={100}
      make={() => ({ title: 'New unit', topics: [] })} render={(unit, updateUnit) => <>
        <label>Unit title<input value={unit.title} onChange={event => updateUnit({ ...unit, title: event.target.value })} /></label>
        <EditorList items={unit.topics} change={topics => updateUnit({ ...unit, topics })} label="Topic" limit={100}
          make={() => ({ title: 'New topic', blocks: [] })} render={(topic, updateTopic) => <>
            <label>Topic title<input value={topic.title} onChange={event => updateTopic({ ...topic, title: event.target.value })} /></label>
            {content.units.some(target => target.id !== unit.id && target.topics.length < 100) &&
              <label>Move topic to unit<select value="" onChange={event => moveTopic(unit.id, topic, event.target.value)}>
                <option value="" disabled>Choose a unit</option>
                {content.units.filter(target => target.id !== unit.id && target.topics.length < 100).map(target =>
                  <option key={target.id} value={target.id}>{target.title}</option>)}
              </select></label>}
            <EditorList items={topic.blocks} change={blocks => updateTopic({ ...topic, blocks })} label="Block" limit={150}
              make={() => ({ type: 'paragraph', text: '' })} render={(block, update) => <>
                <BlockEditor block={block} update={update} user={user} />
                {topics.some(target => target.topic.id !== topic.id && target.topic.blocks.length < 150) &&
                  <label>Move block to topic<select value="" onChange={event => moveBlock(topic.id, block, event.target.value)}>
                    <option value="" disabled>Choose a topic</option>
                    {topics.filter(target => target.topic.id !== topic.id && target.topic.blocks.length < 150).map(target =>
                      <option key={target.topic.id} value={target.topic.id}>{target.unit.title} / {target.topic.title}</option>)}
                  </select></label>}
              </>} />
            {user && <MediaPicker user={user} select={asset =>
              updateTopic({ ...topic, blocks: [...topic.blocks, { id: newId(), type: 'managed-image', assetId: asset.id, text: asset.name }] })} />}
          </>} />
      </>} />
  </>;
}

function useTemplates(user) {
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [error, setError] = useState('');
  async function load(after) {
    try {
      const result = await requestBooks('templates', { user, params: after ? { after } : {} });
      setItems(current => after ? [...current, ...result.templates] : result.templates);
      setNext(result.next);
    } catch (error) { setError(error.message); }
  }
  useEffect(() => { load(); }, [user]);
  return { items, next, error, load };
}

function TemplateLibrary({ user }) {
  const { items, next, error: listingError, load } = useTemplates(user);
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const defaults = selected?.content.settings || {};
  async function perform(action) {
    setBusy(true);
    setError('');
    try {
      if (action === 'delete') {
        await requestBooks('template-delete', { user, body: { id: selected.id, revision: selected.revision } });
        setSelected(null);
      } else {
        const { id, revision } = await requestBooks('template-save', { user, body: {
          name: selected.name, content: selected.content, id: selected.id, revision: selected.revision,
        } });
        setSelected({ ...selected, id, revision });
      }
      await load();
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <section>
    <h2>Book templates</h2>
    <fieldset className="books-form" disabled={busy}>
      <label>Choose template<select value={selected?.id || ''} onChange={async event => {
        const id = event.target.value;
        setPreview(false);
        setError('');
        if (!id) { setSelected(null); return; }
        setBusy(true);
        try { setSelected((await requestBooks('template', { user, params: { id } })).template); }
        catch (error) { setError(error.message); }
        finally { setBusy(false); }
      }}><option value="">Select template</option>{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {next && <button type="button" onClick={() => load(next)}>More templates</button>}
      <button type="button" onClick={() => {
        setPreview(false);
        setSelected({ name: 'New template', content: { schemaVersion: 1, bookType: 'custom', units: [] } });
      }}>Create custom template</button>
      {selected && <>
        <div className="books-actions">
          <button type="button" onClick={() => setPreview(!preview)}>{preview ? 'Back to template' : 'Preview template'}</button>
          <button type="button" onClick={() => setSelected({ name: selected.name + ' copy', content: structuredClone(selected.content) })}>Duplicate template</button>
          {!selected.builtin && <button type="button" onClick={() => perform('save')}>Save template</button>}
          {selected.id && !selected.builtin && <button type="button" onClick={() => {
            if (window.confirm('Delete this reusable template? Existing books keep their content.')) perform('delete');
          }}>Delete template</button>}
        </div>
        {preview ? <BookContents book={{ content: selected.content }} reading preview previewUser={user} /> :
          <fieldset disabled={selected.builtin}>
            <label>Template name<input value={selected.name} onChange={event => setSelected({ ...selected, name: event.target.value })} /></label>
            <label>Contents label<input value={defaults.contentsLabel ?? ''} placeholder="Contents" onChange={event => {
              const { contentsLabel, ...rest } = defaults;
              const value = event.target.value;
              setSelected({ ...selected, content: { ...selected.content, settings: value ? { ...rest, contentsLabel: value } : rest } });
            }} /></label>
            {Object.entries({ theme: ['system','light','dark','sepia'], font: ['standard','large','larger'],
              width: ['standard','narrow','wide'], spacing: ['standard','compact','loose'] }).map(([field, values]) =>
              <label key={field}>{labels(field)}<select value={defaults[field] || ''}
                onChange={event => {
                  const settings = { ...defaults };
                  if (!event.target.value) delete settings[field];
                  else settings[field] = event.target.value;
                  setSelected({ ...selected, content: { ...selected.content, settings } });
                }}><option value="">Default</option>{values.map(value => <option key={value}>{value}</option>)}</select></label>)}
            <PdfSettings content={selected.content} change={content => setSelected({ ...selected, content })} />
            <Structure user={user} content={selected.content} change={content => setSelected({ ...selected, content })} />
          </fieldset>}
      </>}
    </fieldset>
    {(error || listingError) && <p role="alert">{error || listingError}</p>}
  </section>;
}

function CreateBook({ user }) {
  const navigate = useNavigate();
  const templates = useTemplates(user);
  const [templateId, setTemplateId] = useState('module-default');
  const [book, setBook] = useState({ title: '', slug: '', description: '', category: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function importBook(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('File exceeds 3 MiB.');
      const { counts, ...imported } = validateBook(JSON.parse(await file.text()));
      setBook(imported);
      setTemplateId('');
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  return <form className="books-form" onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { id } = await requestBooks('create', { body: { ...book, ...(templateId === 'module-default' ? {} : { templateId }) }, user });
      navigate(root + '/' + id + '/edit', { replace: true });
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }}>
    <label>Import full book JSON<input type="file" accept="application/json,.json" onChange={importBook} disabled={busy} /></label>
    {book.content && <div className="books-actions">
      <p>Imported content is ready to create a new draft.</p>
      <button type="button" onClick={() => setBook(({ content, ...rest }) => rest)}>Clear imported content</button>
    </div>}
    <Metadata value={book} change={(key, value) => setBook({ ...book, [key]: value })} user={user} creating />
    <label>Starting template<select value={templateId} disabled={Boolean(book.content)} onChange={event => setTemplateId(event.target.value)}>
      <option value="module-default">Use Books default</option>
      <option value="">Empty book</option>{templates.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {templates.next && <button type="button" onClick={() => templates.load(templates.next)}>More templates</button>}
    {templates.error && <p role="alert">{templates.error}</p>}
    <button disabled={busy}>Create draft</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function DraftEditor({ initial, user }) {
  const [book, setBook] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [mode, setMode] = useState('visual');
  const [source, setSource] = useState('');
  const [sourceChanged, setSourceChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState(null);
  const [autosave, setAutosave] = useState(false);
  const [edits, setEdits] = useState({ past: [], future: [] });
  const importing = useRef(null);
  const dirty = book !== saved || sourceChanged;
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function edit(key, value) {
    setError('');
    setEdits({ past: [...edits.past.slice(-29), fields(book)], future: [] });
    setBook({ ...book, [key]: value });
  }
  function stepHistory(direction) {
    const { past, future } = edits;
    const value = (direction === 'undo' ? past : future).at(-1);
    if (!value) return;
    setBook({ ...book, ...value });
    setEdits(direction === 'undo' ? { past: past.slice(0, -1), future: [...future, fields(book)] }
      : { past: [...past, fields(book)], future: future.slice(0, -1) });
    setError('');
  }
  async function importSource(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('File exceeds 3 MiB.');
      const input = await file.text();
      const content = mode === 'html' ? htmlToContent(input) : JSON.parse(input);
      validateBook({ ...fields(book), content });
      edit('content', content);
      setSource(mode === 'html' ? contentToHtml(content) : JSON.stringify(content, null, 2));
      setSourceChanged(false);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  function exportSource(fullBook = false) {
    try {
      const content = sourceChanged ? parsedSource() : book.content;
      const html = mode === 'html' && !fullBook;
      const { counts, ...complete } = fullBook ? validateBook({ ...fields(book), content }) : {};
      const blob = new Blob([html ? contentToHtml(content) : JSON.stringify(fullBook ? complete : content, null, 2)], {
        type: html ? 'text/html' : 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = book.slug + (fullBook ? '.book.json' : html ? '.html' : '.json');
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setError(error.message); }
  }
  function parsedSource() {
    const content = mode === 'html' ? htmlToContent(source) : JSON.parse(source);
    validateBook({ ...fields(book), content });
    return content;
  }
  function switchMode(next) {
    if (next === mode) return;
    setError('');
    try {
      const content = sourceChanged ? parsedSource() : book.content;
      if (sourceChanged) edit('content', content);
      setSourceChanged(false);
      if (next === 'json') setSource(JSON.stringify(content, null, 2));
      if (next === 'html') setSource(contentToHtml(content));
      setMode(next);
    } catch (error) { setError(error.message); }
  }
  async function run(action, extra = {}) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action === 'versions') {
        const page = await requestBooks(action, { user, params: { id: saved.id, ...extra } });
        setHistory(current => extra.before ? { ...page, versions: [...current.versions, ...page.versions] } : page);
        return;
      }
      const body = { id: saved.id, revision: saved.revision, ...extra };
      if (action === 'save') {
        const { counts, ...validated } = validateBook({ ...fields(book), content: sourceChanged ? parsedSource() : book.content });
        body.book = validated;
      }
      const result = await requestBooks(action, { body, user });
      const updated = action === 'save' ? { ...saved, ...body.book, revision: result.revision } :
        (await requestBooks('draft', { params: { id: saved.id }, user })).book;
      if (action === 'restore') setEdits({ past: [], future: [] });
      setBook(updated);
      setSaved(updated);
      setSource(mode === 'html' ? contentToHtml(updated.content) : JSON.stringify(updated.content, null, 2));
      setSourceChanged(false);
      if (action === 'publish') setHistory(null);
      setNotice({ save: 'Draft saved', publish: 'Book published', restore: 'Version copied to draft', status: 'Status updated',
        commerce: 'Book access saved' }[action]);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!autosave || !dirty || busy || error) return;
    const timer = setTimeout(() => run('save'), 1800);
    return () => clearTimeout(timer);
  }, [autosave, dirty, busy, error, book, source, sourceChanged, mode]);

  const statusAction = { draft: ['archived', 'Archive'], published: ['unpublished', 'Unpublish'],
    unpublished: ['archived', 'Archive'], archived: [saved.published_version ? 'unpublished' : 'draft', 'Restore archived book'] }[saved.status];

  return <>
    <h2>{saved.title}</h2>
    <p>Status: {saved.status}{saved.published_version ? ' / Version ' + saved.published_version : ''}</p>
    <fieldset disabled={busy} className="books-form">
      <div className="books-actions">
        <button aria-pressed={mode === 'visual'} onClick={() => switchMode('visual')}>Visual Editor</button>
        <button aria-pressed={mode === 'json'} onClick={() => switchMode('json')}>JSON Editor</button>
        <button aria-pressed={mode === 'html'} onClick={() => switchMode('html')}>HTML Editor</button>
        <button aria-pressed={mode === 'preview'} onClick={() => switchMode('preview')}>Draft preview</button>
        {mode === 'visual' && <>
          <button disabled={!edits.past.length} onClick={() => stepHistory('undo')}>Undo edit</button>
          <button disabled={!edits.future.length} onClick={() => stepHistory('redo')}>Redo edit</button>
        </>}
        <button disabled={!dirty} onClick={() => run('save')}>Save draft</button>
        <button disabled={dirty || saved.status === 'archived'} onClick={() => run('publish')}>Publish saved draft</button>
        <button disabled={dirty} onClick={() => {
          if (window.confirm(statusAction[1] + '?')) run('status', { status: statusAction[0] });
        }}>{statusAction[1]}</button>
        <button onClick={() => run('versions')}>Version history</button>
        <button onClick={() => exportSource(true)}>Export full book JSON</button>
      </div>
      <label className="books-check"><input type="checkbox" checked={autosave} onChange={event => setAutosave(event.target.checked)} /> Autosave draft</label>
      <BookCommerce key={saved.id} book={saved} disabled={dirty} onSave={settings => run('commerce', settings)} />
      <BookAnalytics id={saved.id} user={user} />
      {dirty && <p>{autosave && !error ? 'Waiting to autosave...' : 'Unsaved edits'}</p>}
      {busy && <p role="status">Working...</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {history && <section><h3>Version history</h3>
        {!history.versions.length && <p>No publications yet.</p>}
        {history.versions.map(item => <div key={item.version} className="books-actions">
          <span>Version {item.version} / {item.title} / {item.published_at} UTC</span>
          <button disabled={dirty} onClick={() => {
            if (window.confirm('Replace the draft with version ' + item.version + '?')) run('restore', { version: item.version });
          }}>Copy to draft</button>
        </div>)}
        {history.next && <button onClick={() => run('versions', { before: history.next })}>Older versions</button>}
      </section>}
      {mode !== 'preview' && <Metadata value={book} change={edit} user={user} />}
      {mode === 'visual' && <PdfSettings content={book.content} change={content => edit('content', content)} />}
      {mode === 'visual' && <BookReaderDefaults content={book.content} change={content => edit('content', content)} />}
      {mode === 'visual' && <BookLinksEditor content={book.content} change={content => edit('content', content)} />}
      {mode === 'visual' && <details><summary>Bulk import</summary><BulkImport book={fields(book)} onApply={content => edit('content', content)} /></details>}
      {mode === 'visual' && <Structure user={user} content={book.content} change={content => edit('content', content)} />}
      {['json', 'html'].includes(mode) && <>
        <div className="books-actions">
          <button type="button" onClick={() => importing.current.click()}>Import {mode.toUpperCase()}</button>
          <button type="button" onClick={() => exportSource()}>Export {mode.toUpperCase()}</button>
          <input ref={importing} hidden type="file" accept={mode === 'html' ? '.html,.xhtml' : '.json'} onChange={importSource} />
        </div>
        <label>{mode === 'json' ? 'Canonical content JSON' : 'Structured book HTML'}
          <textarea className="books-json" spellCheck={false} value={source}
            onChange={event => { setError(''); setSource(event.target.value); setSourceChanged(true); }} /></label>
      </>}
      {mode === 'preview' && <BookContents book={book} reading preview previewUser={user} />}
    </fieldset>
  </>;
}

function AdminList({ user }) {
  const [panel, setPanel] = useState('books');
  const [result, setResult] = useState({ books: [], next: null });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    requestBooks('list', { user, signal: controller.signal }).then(setResult).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [user]);
  return <>
    <div className="books-actions">
      <button onClick={() => setPanel('books')}>Books</button>
      <button onClick={() => setPanel('templates')}>Templates</button>
      <button onClick={() => setPanel('media')}>Media</button>
      <button onClick={() => setPanel('settings')}>Settings</button>
    </div>
    {panel === 'templates' && <TemplateLibrary user={user} />}
    {panel === 'media' && <MediaLibrary user={user} />}
    {panel === 'settings' && <ModuleSettings user={user} />}
    {panel === 'books' && <>
    <Link className="books-primary" to={root + '/create'}>Create book</Link>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Loading books...</p>}
    {!busy && !error && !result.books.length && <p>No books yet.</p>}
    <div className="books-grid">{result.books.map(book => <article key={book.id}>
      <h2><Link to={root + '/' + book.id + '/edit'}>{book.title}</Link></h2>
      <p>{book.status} / {book.slug}</p>
    </article>)}</div>
    {result.next && <button disabled={busy} onClick={async () => {
      setBusy(true);
      setError('');
      try {
        const page = await requestBooks('list', { user, params: { after: result.next } });
        setResult({ ...page, books: [...result.books, ...page.books.filter(book => !result.books.some(item => item.id === book.id))] });
      } catch (error) { setError(error.message); }
      finally { setBusy(false); }
    }}>Load more books</button>}
    </>}
  </>;
}

export default function BookAdmin({ create = false }) {
  const { user } = useAuth();
  const { bookId } = useParams();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!bookId || !user) return;
    const controller = new AbortController();
    setError('');
    requestBooks('draft', { params: { id: bookId }, user, signal: controller.signal }).then(data => setDraft(data.book)).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [bookId, user]);
  return <main className="books-shell">
    <h1>BookAdminX</h1>
    {(bookId || create) && <p><Link to={root}>All books</Link></p>}
    {error && <p role="alert">{error}</p>}
    {user && (create ? <CreateBook user={user} /> : bookId ?
      draft?.id === bookId ? <DraftEditor key={bookId} initial={draft} user={user} /> :
        !error && <p role="status">Loading draft...</p> : <AdminList user={user} />)}
  </main>;
}
