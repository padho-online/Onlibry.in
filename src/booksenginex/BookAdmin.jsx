import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { answerBlockTypes, blockTypes, bookMetadataFields, bookTypes, linkTypes, listTypes, maxAnswerBlocks, maxTopicBlocks, newBookContent, newId,
  questionKinds, questionTypes, validateBook } from '../../booksenginex/content.mjs';
import { pdfTemplates, pdfVariables } from '../../booksenginex/pdf-templates.mjs';
import { builtins, duplicateBookNode } from '../../booksenginex/templates.mjs';
import BookLinksEditor from './BookLinksEditor';
import MediaLibrary from './MediaLibrary';
import ModuleSettings, { BookReaderDefaults } from './ModuleSettings';
import BookAnalytics from './BookAnalytics';
import { BookContents } from './PublicBooks';
import { requestBooks } from './client';
import { draftFields as fields, answerFromSource, answerToSource, bookFromSource, bookToSource, checkedDraft, downloadSource, importedBlocks,
  nodeFromSource, nodeToSource, selectedNode, sourceFormat, updateNode } from './authoring';
import { ChapterDialog, ItemActions, QuestionDialog, TopicBlocks, appendBlock } from './ChapterWorkspace';
import { BookDialog, DeleteBookDialog } from './BookDialogs';
import ImportWorkspace, { SourceSummary } from './ImportWorkspace';
import SourceWorkspace from './SourceWorkspace';
import BookBlock from './BookBlock';
import BookRichEditor from './BookRichEditor';
import {
  detectStructuredBlockFromText,
  hasMarkdownFormatting,
  normalizeMarkdownToRichHtml,
} from '../../booksenginex/smart-validator.mjs';

const formattablePlainTypes = new Set(['paragraph', 'note', 'tip', 'warning', 'summary', 'definition',
  'example', 'key-concept', 'explanation', 'answer', 'instruction', 'reference']);

function parseSmartListItems(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) return arr.map(v => typeof v === 'string' ? v.trim() : String(v?.text ?? '')).filter(Boolean).slice(0, 100);
    } catch { /* fallback to text/html */ }
  }
  if (/<\s*li\b/i.test(trimmed)) {
    const doc = new DOMParser().parseFromString(trimmed, 'text/html');
    const lis = [...doc.querySelectorAll('li')].map(li => li.textContent.trim()).filter(Boolean);
    if (lis.length) return lis.slice(0, 100);
  }
  return trimmed.split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
    .slice(0, 100);
}

const root = '/admin/books';
const labels = value => value.replaceAll('-', ' ');
const splitTags = value => value.split(',').map(tag => tag.trim()).filter(Boolean);

const bookSections = [
  ['books', 'All books', '/admin/books'],
  ['create', 'Create book', '/admin/books/create'],
  ['bulk', 'Sheet Settings', '/admin/books/bulk'],
  ['templates', 'Templates', '/admin/books?panel=templates'],
  ['media', 'Media library', '/admin/books?panel=media'],
  ['categories', 'Categories', '/admin/books?panel=categories'],
  ['pdf', 'PDF manager', '/admin/books?panel=pdf'],
  ['reports', 'Reports & analytics', '/admin/books?panel=reports'],
  ['settings', 'Settings', '/admin/books?panel=settings'],
];

function BooksNav({ panel, onBulkEditFromSheet, syncingSheet }) {
  return <nav className="books-nav" aria-label="BookAdminX sections">
    {bookSections.map(([key, label, to]) =>
      <Link key={key} className="books-nav-link" to={to} aria-current={panel === key ? 'page' : undefined}>{label}</Link>)}
    {onBulkEditFromSheet && (
      <button type="button" className="books-nav-link" disabled={syncingSheet} onClick={onBulkEditFromSheet}>
        {syncingSheet ? 'Syncing Sheet...' : 'Bulk Edit from Sheet'}
      </button>
    )}
  </nav>;
}

const statusTone = status => ['published', 'draft', 'unpublished', 'archived'].includes(status) ? status : 'draft';
const bookCounts = content => {
  const units = content?.units ?? [];
  const topics = units.flatMap(unit => unit.topics ?? []);
  const questions = topics.flatMap(topic => topic.blocks ?? []).filter(block => ['question', 'mcq'].includes(block.type));
  return { units: units.length, topics: topics.length, questions: questions.length };
};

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
        <label>Individual price (â‚¹) <input type="number" min="0" max="100000" step="0.01" value={price}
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
    <label>Category<input maxLength={120} value={value.category} onChange={event => change('category', event.target.value)} /></label>
    <label>Description<textarea maxLength={3000} value={value.description} onChange={event => change('description', event.target.value)} /></label>
    <div className="books-field-grid">
      {['subtitle', 'author', 'language', 'subject'].map(key => {
        const [label, limit] = bookMetadataFields[key];
        return <label key={key}>{label}<input maxLength={limit} value={metadata[key] ?? ''} onChange={event => set(key, event.target.value)} /></label>;
      })}
    </div>
    {metadata.coverAssetId && <button type="button" onClick={() => clear('coverAssetId')}>Remove cover image</button>}
    {user && <MediaPicker user={user} label="Choose a public cover image" select={asset => set('coverAssetId', asset.id)} />}
    <details>
      <summary>Advanced information</summary>
      <div className="books-form">
        <label>Slug<input maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={!creating} value={value.slug} onChange={event => change('slug', event.target.value)} /></label>
        <label>Public sample<textarea maxLength={1800} value={value.sample_text ?? ''} onChange={event => change('sample_text', event.target.value)} /></label>
        {Object.entries(bookMetadataFields).filter(([key]) => !['subtitle', 'author', 'language', 'subject'].includes(key)).map(([key, [label, limit]]) =>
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
      </div>
    </details>
  </>;
}

function EditorList({ items, change, make, label, render, limit, anchorPrefix }) {
  const dragging = useRef(null);
  function move(from, to) {
    const updated = [...items];
    updated.splice(to, 0, updated.splice(from, 1)[0]);
    change(updated);
  }
  return <>
    {items.map((item, index) => <fieldset key={item.id} id={anchorPrefix ? anchorPrefix + item.id : undefined} onDragOver={event => {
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

function BlockEditor({ block, update, user, answerPart = false, questionOnly = false }) {
  const textInput = useRef(null);
  const changed = (key, value) => update({ ...block, [key]: value });
  const fields = { image: 'Image description', svg: 'SVG markup', equation: 'Display TeX',
    'inline-equation': 'Inline TeX', table: 'Table caption', html: 'Safe HTML', 'rich-text': 'Formatted text source' };
  const width = block.rows?.[0]?.length || 0;
  const meta = block.questionMeta ?? {};
  const updateMeta = (field, value) => {
    const next = { ...meta, [field]: value };
    if (value === '') delete next[field];
    changed('questionMeta', next);
  };
  return <>
    {questionOnly ? <div className="books-field-grid">
      <label>Question type<select value={meta.kind || (block.type === 'mcq' ? 'mcq' : 'short')} onChange={event => {
        const kind = event.target.value;
        const type = ['mcq', 'boolean'].includes(kind) ? 'mcq' : 'question';
        const { options, correct, ...rest } = block;
        update({ ...rest, type, questionMeta: { ...meta, kind },
          ...(type === 'mcq' ? { options: kind === 'boolean' ? ['True', 'False'] : options ?? ['', ''],
            correct: kind === 'boolean' ? 0 : correct ?? 0 } : {}) });
      }}>{Object.entries(questionKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
      <label>Question number<input value={meta.number ?? ''} maxLength={180} placeholder="Automatic" onChange={event => updateMeta('number', event.target.value)} /></label>
    </div> : <label>Block type<select value={block.type} onChange={event => {
      const type = event.target.value;
      if (type === block.type) return;
      update({ id: block.id, type, text: block.text,
        ...(questionTypes.includes(type) ? { answer: block.answer ?? '', ...(block.answerBlocks ? { answerBlocks: block.answerBlocks } : {}),
          ...(block.promptBlocks ? { promptBlocks: block.promptBlocks } : {}) } : {}),
        ...(type === 'mcq' ? { options: ['', ''], correct: 0 } : {}),
        ...(linkTypes.includes(type) ? { url: block.url ?? '' } : {}),
        ...(listTypes.includes(type) ? { items: block.items ?? [''] } : {}),
        ...(type === 'table' ? { rows: [['', ''], ['', '']] } : {}),
      });
    }}>{(answerPart ? answerBlockTypes : blockTypes).filter(type => type !== 'managed-image' || block.type === type)
      .map(type => <option key={type} value={type}>{labels(type)}</option>)}</select></label>}
    {(block.type === 'rich-text' || block.type === 'html') ? (
      <div className="books-form">
        <span className="books-field-label">{fields[block.type]}</span>
        <BookRichEditor
          key={block.id + ':' + block.type}
          value={block.text}
          mode={block.type}
          onChange={value => changed('text', value)}
          onUpgradeToHtml={block.type === 'rich-text' ? nextHtml => update({ ...block, type: 'html', text: typeof nextHtml === 'string' ? nextHtml : block.text }) : undefined}
        />
      </div>
    ) : block.type !== 'separator' && (() => {
      const smartMatch = !questionOnly && formattablePlainTypes.has(block.type) ? detectStructuredBlockFromText(block.text) : null;
      const mdMatch = !questionOnly && formattablePlainTypes.has(block.type) && !smartMatch && hasMarkdownFormatting(block.text);
      return <>
        {!questionOnly && formattablePlainTypes.has(block.type) && (
          <div className="books-actions">
            <button type="button" onClick={() => update({ ...block, type: 'html' })}>
              Open Visual Formatting Editor
            </button>
            {smartMatch && (
              <button type="button" className="books-fix-btn" onClick={() => update({
                id: block.id,
                type: smartMatch.type,
                text: smartMatch.text,
                ...(smartMatch.items ? { items: smartMatch.items } : {}),
                ...(smartMatch.rows ? { rows: smartMatch.rows } : {}),
              })}>
                Smart Convert → {labels(smartMatch.type)}
              </button>
            )}
            {mdMatch && (
              <button type="button" className="books-fix-btn" onClick={() => update({
                ...block,
                type: 'rich-text',
                text: normalizeMarkdownToRichHtml(block.text),
              })}>
                Convert Markdown to Rich Formatting
              </button>
            )}
          </div>
        )}
        <label>{fields[block.type] || (questionOnly ? 'Question prompt' : block.items ? 'List heading' : 'Text')}
          <textarea
            ref={textInput}
            value={block.text}
            onPaste={event => {
              if (questionOnly || !formattablePlainTypes.has(block.type) || block.text.trim()) return;
              const pasted = event.clipboardData.getData('text/plain');
              const detected = detectStructuredBlockFromText(pasted);
              if (detected) {
                event.preventDefault();
                update({
                  id: block.id,
                  type: detected.type,
                  text: detected.text,
                  ...(detected.items ? { items: detected.items } : {}),
                  ...(detected.rows ? { rows: detected.rows } : {}),
                });
              }
            }}
            onChange={event => changed('text', event.target.value)}
          />
        </label>
      </>;
    })()}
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
        <label>List item {index + 1}<input value={item}
          onPaste={event => {
            const pasted = event.clipboardData.getData('text/plain');
            if (!pasted.includes('\n') && !/<\s*li\b/i.test(pasted) && !pasted.trim().startsWith('[')) return;
            const parsed = parseSmartListItems(pasted);
            if (parsed.length > 1) {
              event.preventDefault();
              const next = [...block.items];
              next.splice(index, 1, ...parsed);
              changed('items', next.slice(0, 100));
            }
          }}
          onChange={event => changed('items', block.items.map((value, i) => i === index ? event.target.value : value))} /></label>
        <button type="button" onClick={() => changed('items', block.items.filter((_, i) => i !== index))}>Remove item {index + 1}</button>
      </div>)}
      <div className="books-actions">
        <button type="button" disabled={block.items.length >= 100} onClick={() => changed('items', [...block.items, ''])}>Add list item</button>
      </div>
      <details><summary>Smart paste points (bullets, numbered, HTML or JSON)</summary><div className="books-form">
        <textarea rows={3} placeholder="Paste multiple lines (- point, 1. step, <ul><li>...</li></ul>, or JSON array)..."
          onPaste={event => {
            const parsed = parseSmartListItems(event.clipboardData.getData('text/plain'));
            if (parsed.length) {
              event.preventDefault();
              const existing = block.items.filter(v => v.trim());
              changed('items', [...existing, ...parsed].slice(0, 100));
              event.currentTarget.value = '';
            }
          }} />
      </div></details>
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
    {meta.kind !== 'boolean' && block.options?.map((option, index) => <label key={index}>Choice {index + 1}<input value={option} onChange={event =>
      update({ ...block, options: block.options.map((item, i) => index === i ? event.target.value : item) })} /></label>)}
    {block.options && <>
      <label>Correct choice<select value={block.correct} onChange={event => update({ ...block, correct: Number(event.target.value) })}>
        {block.options.map((value, index) => <option key={index} value={index}>{value || 'Choice ' + (index + 1)}</option>)}
      </select></label>
      {meta.kind !== 'boolean' && <button type="button" disabled={block.options.length >= 8} onClick={() =>
        update({ ...block, options: [...block.options, ''] })}>Add choice</button>}
    </>}
    {questionTypes.includes(block.type) && <>
      <label>Answer or explanation<textarea value={block.answer ?? ''} onChange={event => changed('answer', event.target.value)} /></label>
      {Object.entries({ promptBlocks: 'Question', answerBlocks: 'Answer' }).map(([field, label]) => <details key={field}>
        <summary>Rich {label.toLowerCase()} blocks</summary>
        <EditorList items={block[field] ?? []} change={parts => changed(field, parts)} label={label + ' block'} limit={maxAnswerBlocks}
          make={() => ({ type: 'paragraph', text: '' })}
          render={(part, updatePart) => <BlockEditor block={part} update={updatePart} answerPart />} />
        {user && (block[field]?.length ?? 0) < maxAnswerBlocks && <MediaPicker user={user} select={asset =>
          changed(field, [...(block[field] ?? []), { id: newId(), type: 'managed-image', assetId: asset.id, text: asset.name }])} />}
      </details>)}
      {questionOnly && <details><summary>Question properties</summary><div className="books-field-grid">
        <label>Marks<input type="number" min={0} max={1000} step="any" value={meta.marks ?? ''} onChange={event =>
          updateMeta('marks', event.target.value === '' ? '' : Number(event.target.value))} /></label>
        <label>Year<input type="number" min={1000} max={9999} value={meta.year ?? ''} onChange={event =>
          updateMeta('year', event.target.value === '' ? '' : Number(event.target.value))} /></label>
        <label>Difficulty<input maxLength={180} value={meta.difficulty ?? ''} onChange={event => updateMeta('difficulty', event.target.value)} /></label>
        <label>Source<input maxLength={180} value={meta.source ?? ''} onChange={event => updateMeta('source', event.target.value)} /></label>
        <MetadataList label="Keywords" values={meta.keywords} onChange={value => updateMeta('keywords', value)} />
        <MetadataList label="Tags" values={meta.tags} onChange={value => updateMeta('tags', value)} />
      </div></details>}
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
    <EditorList items={content.units} change={units => change({ ...content, units })} label="Unit" limit={100} anchorPrefix="unit-"
      make={() => ({ title: 'New unit', topics: [] })} render={(unit, updateUnit) => <>
        <label>Unit title<input value={unit.title} onChange={event => updateUnit({ ...unit, title: event.target.value })} /></label>
        <EditorList items={unit.topics} change={topics => updateUnit({ ...unit, topics })} label="Topic" limit={100} anchorPrefix="topic-"
          make={() => ({ title: 'New topic', blocks: [] })} render={(topic, updateTopic) => <>
            <label>Topic title<input value={topic.title} onChange={event => updateTopic({ ...topic, title: event.target.value })} /></label>
            {content.units.some(target => target.id !== unit.id && target.topics.length < 100) &&
              <label>Move topic to unit<select value="" onChange={event => moveTopic(unit.id, topic, event.target.value)}>
                <option value="" disabled>Choose a unit</option>
                {content.units.filter(target => target.id !== unit.id && target.topics.length < 100).map(target =>
                  <option key={target.id} value={target.id}>{target.title}</option>)}
              </select></label>}
            <EditorList items={topic.blocks} change={blocks => updateTopic({ ...topic, blocks })} label="Block" limit={maxTopicBlocks}
              make={() => ({ type: 'paragraph', text: '' })} render={(block, update) => <>
                <BlockEditor block={block} update={update} user={user} />
                {topics.some(target => target.topic.id !== topic.id && target.topic.blocks.length < maxTopicBlocks) &&
                  <label>Move block to topic<select value="" onChange={event => moveBlock(topic.id, block, event.target.value)}>
                    <option value="" disabled>Choose a topic</option>
                    {topics.filter(target => target.topic.id !== topic.id && target.topic.blocks.length < maxTopicBlocks).map(target =>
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
    <p>Reusable starting points for new Books drafts. Preview a starter template or manage your own.</p>
    <div className="books-tpl-grid" aria-label="Starter templates">
      {builtins.map(template => <article className="books-tpl-card" key={template.id}>
        <span className="books-tpl-icon" aria-hidden="true">{template.name.slice(0, 2).toUpperCase()}</span>
        <h3>{template.name}</h3>
        <p>{template.content.units.length ? 'Starter structure built around ' + template.content.units[0].title.toLowerCase() + '.' : 'Empty canvas for a fully custom book.'}</p>
        <div className="books-tpl-actions">
          <button type="button" onClick={() => { setPreview(true); setSelected(structuredClone(template)); }}>Preview</button>
        </div>
      </article>)}
    </div>
    <h2 style={{ marginTop: 20 }}>Custom templates</h2>
    <div className="books-tpl-grid" aria-label="Custom templates">
      {items.filter(item => !item.builtin).map(item => <article className="books-tpl-card" data-active={selected?.id === item.id} key={item.id}>
        <span className="books-tpl-icon" aria-hidden="true">{item.name.slice(0, 2).toUpperCase()}</span>
        <h3>{item.name}</h3>
        <p>{item.builtin ? 'Built-in template' : 'Custom reusable template'}</p>
        <div className="books-tpl-actions">
          <button type="button" disabled={busy} onClick={async () => {
            setPreview(false);
            setError('');
            setBusy(true);
            try { setSelected((await requestBooks('template', { user, params: { id: item.id } })).template); }
            catch (error) { setError(error.message); }
            finally { setBusy(false); }
          }}>Open</button>
        </div>
      </article>)}
      <article className="books-tpl-card">
        <span className="books-tpl-icon" aria-hidden="true">+</span>
        <h3>New template</h3>
        <p>Start an empty reusable template with its own reader defaults.</p>
        <div className="books-tpl-actions">
          <button type="button" onClick={() => {
            setPreview(false);
            setSelected({ name: 'New template', content: { schemaVersion: 1, bookType: 'custom', units: [] } });
          }}>Create custom template</button>
        </div>
      </article>
    </div>
    {next && <div className="books-actions"><button type="button" onClick={() => load(next)}>Load more templates</button></div>}
    {selected && <fieldset className="books-form" disabled={busy} style={{ marginTop: 12 }}>
      <div className="books-actions">
        <h2 style={{ margin: 0 }}>{selected.name}</h2>
        {selected.id && <Link to={root + '/create?template=' + encodeURIComponent(selected.id)}>Use template</Link>}
        <button type="button" onClick={() => setPreview(!preview)}>{preview ? 'Back to template' : 'Preview template'}</button>
        <button type="button" onClick={() => setSelected({ name: selected.name + ' copy', content: structuredClone(selected.content) })}>Duplicate template</button>
        {!selected.builtin && <button type="button" onClick={() => perform('save')}>Save template</button>}
        {selected.id && !selected.builtin && <button type="button" onClick={() => {
          if (window.confirm('Delete this reusable template? Existing books keep their content.')) perform('delete');
        }}>Delete template</button>}
        <button type="button" onClick={() => { setSelected(null); setPreview(false); }}>Close</button>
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
    </fieldset>}
    {(error || listingError) && <p role="alert">{error || listingError}</p>}
  </section>;
}

function CreateBook({ user }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const templates = useTemplates(user);
  const [method, setMethod] = useState(params.has('import') ? 'import' : params.has('template') ? 'template' : 'empty');
  const [templateId, setTemplateId] = useState(params.get('template') || 'module-default');
  const [book, setBook] = useState({ title: '', slug: '', description: '', category: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(params.has('import'));
  const generatedSlug = book.title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 92).replace(/-$/, '');
  const ready = { ...book, slug: book.slug || generatedSlug || 'book-' + newId().slice(0, 8) };
  return <><form className="books-create books-form" onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const useTemplate = method === 'template';
      const { id } = await requestBooks('create', { body: {
        ...ready, ...(useTemplate && templateId === 'module-default' ? {} : { templateId: useTemplate ? templateId : '' }),
      }, user });
      navigate(root + '/' + id + '/edit', { replace: true });
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }}>
    <h2>Create book</h2>
    <div className="books-toolbar-group" role="group" aria-label="Creation method">
      {Object.entries({ empty: 'Empty book', template: 'Use template', import: 'Import file', paste: 'Paste JSON or HTML' }).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={method === key} onClick={() => {
          setMethod(key);
          if (key === 'import' || key === 'paste') setImporting(true);
          else setBook(({ content, ...metadata }) => metadata);
        }}>{label}</button>)}
    </div>
    {method === 'template' && <label>Starting template<select value={templateId} onChange={event => setTemplateId(event.target.value)}>
      <option value="module-default">Use Books default</option>
      {templates.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    {method === 'template' && templates.next && <button type="button" onClick={() => templates.load(templates.next)}>More templates</button>}
    {method === 'template' && templates.error && <p role="alert">{templates.error}</p>}
    {book.content && <SourceSummary book={book} />}
    <fieldset className="books-form" disabled={busy}>
      <legend>Book information</legend>
      <Metadata value={book} change={(key, value) => setBook({ ...book, [key]: value })} user={user} creating />
    </fieldset>
    <div className="books-actions">
      <button className="books-primary" disabled={busy || (['import', 'paste'].includes(method) && !book.content)}>
        {busy ? 'Creating…' : 'Create draft'}
      </button>
      <Link to={root}>Cancel</Link>
    </div>
    {error && <p role="alert">{error}</p>}
  </form>
    {importing && <ImportWorkspace book={{ ...book, content: book.content ?? newBookContent() }} creating
      onClose={() => setImporting(false)} onApply={value => { setBook(value); setImporting(false); }} />}
  </>;
}

const statusChange = {
  draft: ['archived', 'Archive'], published: ['unpublished', 'Unpublish'], unpublished: ['archived', 'Archive'],
};
const statusActionFor = book => statusChange[book.status] ?? [book.published_version ? 'unpublished' : 'draft', 'Restore archived book'];

function contentIds(content) {
  const ids = [];
  for (const unit of content.units) {
    ids.push(unit.id);
    for (const topic of unit.topics) {
      ids.push(topic.id);
      for (const block of topic.blocks) ids.push(block.id, ...[...(block.promptBlocks ?? []), ...(block.answerBlocks ?? [])].map(part => part.id));
    }
  }
  return ids;
}

export function DraftEditor({ initial, user }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const quick = params.get('open');
  const [book, setBook] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [mode, setMode] = useState(quick === 'preview' ? 'preview' : 'visual');
  const [selection, setSelection] = useState({});
  const [answerMode, setAnswerMode] = useState(false);
  const [source, setSource] = useState('');
  const [original, setOriginal] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState(null);
  const [settings, setSettings] = useState(quick === 'versions' ? 'Versions' : quick === 'pdf' ? 'PDF' : quick === 'pricing' ? 'Access & pricing' : '');
  const [modal, setModal] = useState(quick === 'question' ? initial.content.units.length ? 'question' : 'chapter-for-question' : '');
  const [autosave, setAutosave] = useState(false);
  const [edits, setEdits] = useState({ past: [], future: [] });
  const unapplied = source !== original;
  const dirty = book !== saved || unapplied;
  const { unit, topic, block } = selectedNode(book.content, selection);
  const scoped = block || topic || unit;
  const scope = block ? 'question' : topic ? 'topic' : unit ? 'chapter' : 'book';
  const sourceMode = mode === 'json' || mode === 'html';
  const statusAction = statusActionFor(saved);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function replace(next) {
    setError('');
    setEdits({ past: [...edits.past.slice(-29), fields(book)], future: [] });
    setBook({ ...book, ...next });
  }
  function edit(key, value) { replace({ [key]: value }); }
  function stepHistory(direction) {
    const { past, future } = edits;
    const value = (direction === 'undo' ? past : future).at(-1);
    if (!value) return;
    setBook({ ...book, ...value });
    setEdits(direction === 'undo' ? { past: past.slice(0, -1), future: [...future, fields(book)] }
      : { past: [...past, fields(book)], future: future.slice(0, -1) });
    setError('');
  }
  function currentSource(format, target, answer) {
    const item = selectedNode(book.content, target);
    if (answer && item.block) return answerToSource(item.block, format);
    if (item.block) return nodeToSource(item.block, 'question', format);
    if (item.topic) return nodeToSource(item.topic, 'topic', format);
    if (item.unit) return nodeToSource(item.unit, 'chapter', format);
    return bookToSource(book, format);
  }
  function open(nextMode, target = selection, answer = false) {
    if (unapplied && !window.confirm('Discard unapplied source changes?')) return;
    setSelection(target);
    setAnswerMode(answer);
    setMode(nextMode);
    setSettings('');
    setError('');
    const text = nextMode === 'html' || nextMode === 'json' ? currentSource(nextMode, target, answer) : '';
    setOriginal(text);
    setSource(text);
  }
  function parse(text) {
    const format = sourceFormat(text) ?? mode;
    if (!scoped) return checkedDraft(bookFromSource(text, format, book, 'replace'), saved.slug);
    const { answer, answerBlocks, ...question } = block ?? {};
    const value = answerMode ? { ...question, ...answerFromSource(text, format) } : nodeFromSource(text, scope, format, scoped);
    if (answerMode && 'answerBlocks' in value) value.answerBlocks = importedBlocks(value.answerBlocks, answerBlocks);
    return checkedDraft({ ...fields(book), content: updateNode(book.content, selection, value) }, saved.slug);
  }
  function serialize(candidate) {
    const target = selectedNode(candidate.content, selection);
    if (answerMode) return answerToSource(target.block, mode);
    return scoped ? nodeToSource(target.block || target.topic || target.unit, scope, mode) : bookToSource(candidate, mode);
  }
  function apply(candidate) {
    const retained = new Set(contentIds(candidate.content));
    if (contentIds(book.content).some(id => !retained.has(id)) && !window.confirm('Apply changes that remove existing content?')) return;
    replace(candidate);
    const text = serialize(candidate);
    setSource(text);
    setOriginal(text);
    setNotice('Source applied to draft');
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
      if (action === 'save') body.book = checkedDraft(fields(book), saved.slug);
      const result = await requestBooks(action, { body, user });
      const updated = action === 'save' ? { ...saved, ...body.book, revision: result.revision } :
        (await requestBooks('draft', { params: { id: saved.id }, user })).book;
      if (action === 'restore') {
        setEdits({ past: [], future: [] });
        setSelection({});
      }
      setBook(updated);
      setSaved(updated);
      if (action === 'publish') setHistory(null);
      setNotice({ save: 'Draft saved', publish: 'Book published', restore: 'Version copied to draft',
        status: 'Status updated', commerce: 'Book access saved' }[action]);
    } catch (problem) { setError(problem.message); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!autosave || !dirty || unapplied || busy || error) return;
    const timer = setTimeout(() => run('save'), 1800);
    return () => clearTimeout(timer);
  }, [autosave, dirty, unapplied, busy, error, book]);
  useEffect(() => {
    if (settings === 'Versions' && !history && !busy && !error) run('versions');
  }, [settings, history, busy, error]);

  function addQuestion() {
    if (unapplied) return;
    setModal(book.content.units.length ? 'question' : 'chapter-for-question');
  }
  const patchNode = (target, value) => edit('content', updateNode(book.content, target, value));
  const updateTopic = value => patchNode({ unitId: unit.id, topicId: topic.id }, value);
  const updateUnit = value => patchNode({ unitId: unit.id }, value);
  const findTopic = book.content.units.flatMap(group => group.topics.map(node => ({ group, node })));
  const counts = bookCounts(book.content);
  const sourceName = book.slug + (scoped ? '-' + scoped.id : '') + (answerMode ? '-answer' : '');
  return <>
    <header className="books-editor-head">
      <div className="books-title-block">
        <Link to={root} onClick={event => { if (dirty && !window.confirm('Leave with unsaved draft changes?')) event.preventDefault(); }}>← All books</Link>
        <h1>{book.title}</h1>
        <div className="books-meta">
          <span className="books-badge" data-tone={statusTone(saved.status)}>{saved.status}</span>
          {saved.published_version && <span>Version {saved.published_version}</span>}
          <span>{unapplied ? 'Unapplied source' : dirty ? 'Unsaved edits' : 'Saved'}</span>
        </div>
      </div>
      <div className="books-actions">
        <button type="button" disabled={busy} aria-pressed={mode === 'preview'} onClick={() => open('preview')}>Draft preview</button>
        <button type="button" disabled={!dirty || unapplied || busy} onClick={() => run('save')}>Save draft</button>
        <button type="button" className="books-primary" disabled={dirty || saved.status === 'archived' || busy}
          onClick={() => run('publish')}>{saved.published_version ? 'Publish update' : 'Publish saved draft'}</button>
        <details className="books-menu"><summary>More</summary><div>
          <button type="button" disabled={dirty || busy} onClick={() => {
            if (window.confirm(statusAction[1] + '?')) run('status', { status: statusAction[0] });
          }}>{statusAction[1]}</button>
          <button type="button" onClick={() => setSettings('Versions')}>Version history</button>
          <button type="button" disabled={dirty || busy} onClick={() => setModal('delete')}>Delete book</button>
        </div></details>
      </div>
    </header>
    <div className="books-editor-toolbar">
      {Object.entries({ visual: 'Visual Editor', json: 'JSON Editor', html: 'HTML Editor' }).map(([key, label]) =>
        <button type="button" key={key} disabled={busy} aria-pressed={mode === key && !settings} onClick={() => open(key)}>{label}</button>)}
      <span className="books-divider" aria-hidden="true" />
      <button type="button" disabled={busy || unapplied} onClick={addQuestion}>Add question</button>
      <button type="button" disabled={busy || unapplied} onClick={() => setModal('import')}>Import</button>
      <details className="books-menu"><summary>Export</summary><div>
        {['json', 'html'].map(format => <button type="button" key={format} onClick={() =>
          downloadSource(currentSource(format, selection, answerMode), sourceName, format)}>{format.toUpperCase()}</button>)}
      </div></details>
      <button type="button" disabled={!edits.past.length || busy || sourceMode} onClick={() => stepHistory('undo')}>Undo</button>
      <button type="button" disabled={!edits.future.length || busy || sourceMode} onClick={() => stepHistory('redo')}>Redo</button>
      <button type="button" disabled={unapplied} aria-pressed={Boolean(settings)} onClick={() => setSettings(settings ? '' : 'General')}>Settings</button>
      <label className="books-check"><input type="checkbox" checked={autosave} onChange={event => setAutosave(event.target.checked)} /> Autosave draft</label>
    </div>
    {busy && <p role="status">Working…</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="books-editor books-author-workspace">
      <aside className="books-editor-side" aria-label="Book structure">
        <strong>Book structure</strong>
        <div className="books-actions">
          <button type="button" disabled={busy || unapplied || counts.units >= 100} onClick={() => setModal('chapter')}>Add chapter / unit</button>
        </div>
        <nav className="books-outline" aria-label="Select content">
          <button type="button" aria-current={!scoped && !settings ? 'true' : undefined}
            onClick={() => open(sourceMode ? mode : 'visual', {})}>Whole book</button>
          {book.content.units.map((group, index) => <div key={group.id}>
            <button type="button" aria-current={unit === group && !topic ? 'true' : undefined}
              onClick={() => open(sourceMode ? mode : 'visual', { unitId: group.id })}>{index + 1}. {group.title}</button>
            {unit === group && group.topics.map(item => <button type="button" className="books-outline-topic" key={item.id}
              aria-current={topic === item ? 'true' : undefined}
              onClick={() => open(sourceMode ? mode : 'visual', { unitId: group.id, topicId: item.id })}>{item.title}</button>)}
          </div>)}
        </nav>
        <small>{counts.units} chapters · {counts.topics} topics · {counts.questions} questions</small>
      </aside>
      <fieldset className="books-editor-canvas books-form" disabled={busy}>
        {settings ? <>
          <div className="books-toolbar-group" role="group" aria-label="Book settings">
            {['General', 'Classification', 'Access & pricing', 'Reader', 'PDF', 'Offline', 'Advertisements', 'SEO', 'Versions', 'Analytics'].map(name =>
              <button key={name} type="button" aria-pressed={settings === name} onClick={() => setSettings(name)}>{name}</button>)}
          </div>
          {settings === 'General' && <Metadata value={book} change={edit} user={user} />}
          {settings === 'Classification' && <BookLinksEditor content={book.content} change={content => edit('content', content)} />}
          {['Access & pricing', 'Offline'].includes(settings) && <BookCommerce key={saved.revision} book={saved} disabled={dirty} onSave={value => run('commerce', value)} />}
          {settings === 'Reader' && <BookReaderDefaults content={book.content} change={content => edit('content', content)} />}
          {settings === 'PDF' && <PdfSettings content={book.content} change={content => edit('content', content)} />}
          {settings === 'Advertisements' && <label className="books-check">
            <input type="checkbox" checked={book.content.settings?.allowAds !== false} onChange={event =>
              edit('content', { ...book.content, settings: { ...book.content.settings, allowAds: event.target.checked } })} /> Allow Books ad placements
          </label>}
          {settings === 'SEO' && <label>Public sample<textarea maxLength={1800} value={book.sample_text ?? ''} onChange={event => edit('sample_text', event.target.value)} /></label>}
          {settings === 'Analytics' && <BookAnalytics id={saved.id} user={user} />}
          {settings === 'Versions' && history && <div className="books-history">
            {!history.versions.length && <p>No publications yet.</p>}
            {history.versions.map(item => <div key={item.version} className="books-history-row">
              <span>Version {item.version} · {item.published_at} UTC</span>
              <button type="button" disabled={dirty || busy} onClick={() => {
                if (window.confirm('Replace the draft with version ' + item.version + '?')) run('restore', { version: item.version });
              }}>Copy to draft</button>
            </div>)}
            {history.next && <button type="button" onClick={() => run('versions', { before: history.next })}>Older versions</button>}
          </div>}
        </> : sourceMode ? <>
          <h2>{answerMode ? 'Answer source' : block ? 'Content block' : topic?.title || unit?.title || 'Whole book'}</h2>
          <SourceWorkspace key={sourceName + ':' + mode} format={mode} value={source} change={setSource} parse={parse}
            serialize={serialize} apply={apply} name={sourceName}
            existingBook={book} scope={answerMode ? 'answer' : scope} operation="replace"
            sourceContext={{ unitName: unit?.title, topicName: topic?.title, blockId: block?.id,
              questionId: block && questionTypes.includes(block.type) ? block.id : undefined,
              questionNumber: block?.questionMeta?.number }}
            preview={candidate => <BookContents book={candidate} reading preview previewUser={user} />} />
        </> : mode === 'preview' ? <BookContents book={book} reading preview previewUser={user} /> :
          block ? <>
            <div className="books-actions">
              <button type="button" onClick={() => open('visual', { unitId: unit.id, topicId: topic.id })}>← {topic.title}</button>
              {questionTypes.includes(block.type) && <>
                <button type="button" onClick={() => setModal('edit-question')}>Edit question</button>
                <button type="button" onClick={() => open('json', selection, true)}>Answer JSON</button>
                <button type="button" onClick={() => open('html', selection, true)}>Answer HTML</button>
              </>}
            </div>
            {questionTypes.includes(block.type) ? <BookBlock block={block} user={user} /> :
              <BlockEditor block={block} update={value => patchNode(selection, value)} user={user} />}
            <ItemActions items={topic.blocks} item={block} change={blocks => updateTopic({ ...topic, blocks })}
              onDuplicate={blockId => setSelection({ ...selection, blockId })} name={questionTypes.includes(block.type) ? 'question' : 'block'} limit={maxTopicBlocks} />
            <label>Move to topic<select value="" onChange={event => {
              const destination = findTopic.find(({ node }) => node.id === event.target.value);
              const content = updateNode(book.content, { unitId: unit.id, topicId: topic.id }, { ...topic, blocks: topic.blocks.filter(item => item !== block) });
              const next = appendBlock(content, destination.group.id, destination.node.id, block);
              edit('content', next.content);
              setSelection({ unitId: destination.group.id, topicId: next.topicId, blockId: block.id });
            }}><option value="" disabled>Choose destination</option>
              {findTopic.filter(({ node }) => node !== topic && node.blocks.length < maxTopicBlocks).map(({ group, node }) =>
                <option key={node.id} value={node.id}>{group.title} / {node.title}</option>)}
            </select></label>
          </> : topic ? <>
            <h2>{topic.title}</h2>
            <label>Topic title<input maxLength={180} value={topic.title} onChange={event => updateTopic({ ...topic, title: event.target.value })} /></label>
            <ItemActions items={unit.topics} item={topic} change={topics => updateUnit({ ...unit, topics })} name="topic"
              onDuplicate={topicId => setSelection({ unitId: unit.id, topicId })} />
            <label>Move topic to chapter<select value="" onChange={event => {
              const target = book.content.units.find(group => group.id === event.target.value);
              const content = updateNode(book.content, { unitId: unit.id }, { ...unit, topics: unit.topics.filter(item => item !== topic) });
              edit('content', updateNode(content, { unitId: target.id }, { ...target, topics: [...target.topics, topic] }));
              setSelection({ unitId: target.id, topicId: topic.id });
            }}><option value="" disabled>Choose destination</option>
              {book.content.units.filter(group => group !== unit && group.topics.length < 100).map(group =>
                <option key={group.id} value={group.id}>{group.title}</option>)}
            </select></label>
            <div className="books-actions">
              <button type="button" onClick={addQuestion}>Add question</button>
              {[['heading', 'Add section'], ['paragraph', 'Add theory'], ['html', 'Add rich visual block'], ['unordered-list', 'Add bullet list'], ['ordered-list', 'Add numbered list']].map(([type, label]) =>
                <button type="button" key={type} disabled={topic.blocks.length >= maxTopicBlocks} onClick={() => {
                  const value = { id: newId(), type, text: '' };
                  updateTopic({ ...topic, blocks: [...topic.blocks, value] });
                  setSelection({ ...selection, blockId: value.id });
                }}>{label}</button>)}
            </div>
            {topic.blocks.length < maxTopicBlocks && <MediaPicker user={user} select={asset =>
              updateTopic({ ...topic, blocks: [...topic.blocks, { id: newId(), type: 'managed-image', assetId: asset.id, text: asset.name }] })} />}
            <TopicBlocks key={topic.id} topic={topic} onSelect={blockId => setSelection({ ...selection, blockId })} />
          </> : unit ? <>
            <h2>{unit.title}</h2>
            <label>Chapter title<input maxLength={180} value={unit.title} onChange={event => updateUnit({ ...unit, title: event.target.value })} /></label>
            <details><summary>Chapter information</summary><div className="books-form">
              <label>Chapter number<input maxLength={40} value={unit.number ?? ''} onChange={event => updateUnit({ ...unit, number: event.target.value })} /></label>
              <label>Description<textarea maxLength={1600} value={unit.description ?? ''} onChange={event => updateUnit({ ...unit, description: event.target.value })} /></label>
              <label>Introduction<textarea maxLength={5000} value={unit.introduction ?? ''} onChange={event => updateUnit({ ...unit, introduction: event.target.value })} /></label>
            </div></details>
            <ItemActions items={book.content.units} item={unit} change={units => edit('content', { ...book.content, units })}
              name="chapter" onDuplicate={unitId => setSelection({ unitId })} />
            <div className="books-actions">
              <button type="button" disabled={unit.topics.length >= 100} onClick={() => {
                const topic = { id: newId(), title: 'New topic', blocks: [] };
                updateUnit({ ...unit, topics: [...unit.topics, topic] });
                setSelection({ unitId: unit.id, topicId: topic.id });
              }}>Add topic</button>
              <button type="button" onClick={addQuestion}>Add question</button>
              {[['heading', 'Add section'], ['paragraph', 'Add theory'], ['html', 'Add rich visual block'], ['unordered-list', 'Add bullet list'], ['ordered-list', 'Add numbered list']].map(([type, label]) =>
                <button type="button" key={type} onClick={() => {
                  const value = { id: newId(), type, text: '' };
                  try {
                    const next = appendBlock(book.content, unit.id, '', value);
                    edit('content', next.content);
                    setSelection({ unitId: unit.id, topicId: next.topicId, blockId: value.id });
                  } catch (problem) { setError(problem.message); }
                }}>{label}</button>)}
            </div>
          </> : <>
            <SourceSummary book={book} />
            <label>Book type<select value={book.content.bookType} onChange={event => edit('content', { ...book.content, bookType: event.target.value })}>
              {bookTypes.map(type => <option key={type} value={type}>{labels(type)}</option>)}
            </select></label>
            {!counts.units && <button type="button" className="books-primary" onClick={() => setModal('chapter')}>Add first chapter</button>}
          </>}
      </fieldset>
    </div>
    {(modal === 'chapter' || modal === 'chapter-for-question') && <ChapterDialog units={book.content.units} onClose={() => setModal('')} onAdd={(chapter, index) => {
      edit('content', { ...book.content, units: book.content.units.toSpliced(index, 0, chapter) });
      open('visual', { unitId: chapter.id });
      setModal(modal === 'chapter-for-question' ? 'question' : '');
    }} />}
    {['question', 'edit-question'].includes(modal) && book.content.units.length > 0 && <QuestionDialog content={book.content} user={user}
      selection={{ unitId: unit?.id, topicId: topic?.id, blockId: modal === 'edit-question' ? block.id : undefined }}
      ExistingEditor={BlockEditor} onClose={() => setModal('')} onSave={(value, unitId, topicId, another) => {
        const editing = modal === 'edit-question';
        const next = editing ? { content: updateNode(book.content, selection, value), topicId } : appendBlock(book.content, unitId, topicId, value);
        const changed = checkedDraft({ ...fields(book), content: next.content }, saved.slug);
        replace(changed);
        if (!another) {
          open('visual', { unitId, topicId: next.topicId, blockId: value.id });
          setModal('');
        }
        return next.topicId;
      }} />}
    {modal === 'import' && <ImportWorkspace book={fields(book)} selection={selection} onClose={() => setModal('')} onApply={value => {
      replace(value);
      open('visual', selection);
      setModal('');
    }} />}
    {modal === 'delete' && <DeleteBookDialog id={saved.id} user={user} onClose={() => setModal('')} onDeleted={() => navigate(root, { replace: true })} />}
  </>;
}

function AdminList({ user }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const panel = bookSections.some(([key]) => key === params.get('panel')) ? params.get('panel') : 'books';
  const [result, setResult] = useState({ books: [], next: null });
  const [counts, setCounts] = useState(null);
  const [resource, setResource] = useState(null);
  const [tab, setTab] = useState('all');
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(params.get('category') ?? '');
  const [access, setAccess] = useState('all');
  const [sort, setSort] = useState('recent');
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [menu, setMenu] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const table = panel === 'books' || panel === 'reports';
  const filters = { q: search, status: tab, category, access, sort };
  useEffect(() => {
    if (!table && !['categories', 'pdf'].includes(panel)) return;
    const controller = new AbortController();
    const options = { user, signal: controller.signal };
    setBusy(true);
    setError('');
    setSelected([]);
    const request = table ? requestBooks('list', { ...options, params: filters })
      .then(page => { if (!controller.signal.aborted) setResult(page); }) :
      requestBooks(panel === 'categories' ? 'admin-categories' : 'admin-pdf-jobs', options)
        .then(data => { if (!controller.signal.aborted) setResource(data); });
    request.catch(problem => {
      if (!controller.signal.aborted) setError(problem.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [user, panel, search, tab, category, access, sort, refresh]);
  useEffect(() => {
    if (panel !== 'books') return;
    const controller = new AbortController();
    requestBooks('admin-counts', { user, signal: controller.signal }).then(setCounts)
      .catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [user, panel, refresh]);
  const count = counts?.counts ?? {};
  const stats = [
    ['Total books', counts?.total],
    ['Published', count.published ?? 0],
    ['Drafts', (count.draft ?? 0) + (count.unpublished ?? 0)],
    ['Archived', count.archived ?? 0],
  ];
  const editorPath = (book, open) => root + '/' + book.id + '/edit' + (open ? '?open=' + open : '');
  async function run(task, mutation = true) {
    setBusy(true);
    setError('');
    try {
      await task();
      setMenu(null);
    } catch (problem) { setError(problem.message); }
    finally {
      setBusy(false);
      if (mutation) setRefresh(value => value + 1);
    }
  }
  async function status(book, value) {
    await requestBooks('status', { user, body: { id: book.id, revision: book.revision, status: value } });
  }
  async function bulkEditFromSheet() {
    if (!window.confirm('This will read the "Editor" sheet, update matching books in D1 (blank cells stay unchanged), and clear succeeded rows. Continue?')) return;
    await run(async () => {
      const readRes = await requestBooks('bulk-gas', { user, body: { action: 'readEditor' } });
      if (!readRes?.success) throw Error(readRes?.error || 'Failed to read Editor sheet');
      const rows = readRes.rows || [];
      if (!rows.length) {
        window.alert('Editor sheet has no pending rows.');
        return;
      }
      const batchSize = 10;
      const runKey = 'bookbulk-' + Date.now();
      let totalSucceeded = 0;
      let totalFailed = 0;
      const allResults = [];
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        const chunk = rows.slice(offset, offset + batchSize);
        const res = await requestBooks('bulk-apply', {
          user,
          body: { rows: chunk, idempotencyKey: `${runKey}-b${offset}`, batchSize },
        });
        totalSucceeded += res.succeeded || 0;
        totalFailed += res.failed || 0;
        allResults.push(...(res.results || []).map(r => ({ ...r, jobId: res.jobId, globalRowIndex: offset + r.rowIndex })));
      }
      const succeededSheetRows = allResults
        .filter(r => r.status === 'success' || r.status === 'skipped')
        .map(r => rows[r.globalRowIndex]?._sheetRow)
        .filter(Boolean);
      if (succeededSheetRows.length) {
        await requestBooks('bulk-gas', {
          user,
          body: {
            action: 'acknowledgeEditor',
            succeededSheetRows,
            logs: allResults.map(r => ({ jobId: r.jobId, bookId: r.id, operation: r.operation || 'UPDATE', status: r.status, message: r.error || 'Applied' })),
            errors: allResults.filter(r => r.status === 'failed').map(r => ({ bookId: r.id, operation: r.operation || 'UPDATE', error: r.error, row: rows[r.globalRowIndex] })),
          },
        }).catch(() => null);
      }
      window.alert(`Bulk Edit from Sheet complete: ${totalSucceeded} updated, ${totalFailed} failed.`);
    });
  }
  const bulk = result.books.filter(book => selected.includes(book.id));
  const archivable = bulk.filter(book => ['unpublished', 'draft'].includes(book.status));
  return <>
    <BooksNav panel={panel} onBulkEditFromSheet={bulkEditFromSheet} syncingSheet={busy} />
    {table && <>
      {panel === 'books' && <div className="books-stat-grid">
        {stats.map(([label, value]) => <div className="books-stat" key={label}>
          <span className="books-stat-label">{label}</span><span className="books-stat-value">{counts ? value : '—'}</span>
        </div>)}
      </div>}
      <div className="books-toolbar">
        <div className="books-toolbar-group" role="group" aria-label="Filter by status">
          {[['all', 'All books'], ['published', 'Published'], ['draft', 'Drafts'], ['archived', 'Archived']].map(([key, label]) =>
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
        </div>
        <form className="books-toolbar-group" onSubmit={event => { event.preventDefault(); setSearch(term.trim()); }}>
          <input type="search" aria-label="Search books" placeholder="Search title, slug or category" value={term} maxLength={180}
            onChange={event => { setTerm(event.target.value); if (!event.target.value) setSearch(''); }} />
          <button type="submit">Search</button>
        </form>
      </div>
      <div className="books-toolbar">
        <div className="books-toolbar-group">
          <input key={params.get('category')} aria-label="Category" placeholder="Category" defaultValue={category} maxLength={120}
            onBlur={event => setCategory(event.target.value.trim())}
            onKeyDown={event => { if (event.key === 'Enter') setCategory(event.currentTarget.value.trim()); }} />
          <select aria-label="Reading access" value={access} onChange={event => setAccess(event.target.value)}>
            <option value="all">All access</option><option value="free">Free</option><option value="restricted">Premium</option>
          </select>
          <select aria-label="Sort books" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="recent">Last updated</option><option value="title">Title A–Z</option>
          </select>
        </div>
        <div className="books-toolbar-group">
          {archivable.length > 0 && <button type="button" disabled={busy} onClick={() => {
            if (window.confirm('Archive ' + archivable.length + ' selected drafts?')) run(async () => {
              const results = await Promise.allSettled(archivable.map(book => status(book, 'archived')));
              const failures = results.filter(result => result.status === 'rejected');
              if (failures.length) throw Error(failures.length + ' books were not archived. ' + failures[0].reason.message);
            });
          }}>Archive selected drafts</button>}
          <Link to={root + '/create?import=1'}>Import book</Link>
          <Link className="books-primary" to={root + '/create'}>Create book</Link>
        </div>
      </div>
      {busy && <p role="status">Loading books…</p>}
      {!busy && <div className="books-table-wrap">
        <table className="books-table-grid">
          <thead><tr>
            <th><input type="checkbox" aria-label="Select all visible books" checked={Boolean(result.books.length && bulk.length === result.books.length)}
              onChange={event => setSelected(event.target.checked ? result.books.map(book => book.id) : [])} /></th>
            <th>Book</th><th>Category</th><th>Chapters</th><th>Questions</th><th>Access</th><th>Status</th><th>Actions</th>
          </tr></thead>
          <tbody>
            {!result.books.length && <tr><td colSpan={8}>No books match this view.</td></tr>}
            {result.books.map(book => <tr key={book.id}>
              <td><input type="checkbox" aria-label={'Select ' + book.title} checked={selected.includes(book.id)} onChange={event =>
                setSelected(event.target.checked ? [...selected, book.id] : selected.filter(id => id !== book.id))} /></td>
              <td><div className="books-admin-book-cell">
                {book.status === 'published' && book.coverAssetId ?
                  <img src={'/api/books?' + new URLSearchParams({ action: 'cover-public', slug: book.slug,
                    version: book.published_version, asset: book.coverAssetId })} alt="" loading="lazy" /> :
                  <span><BookOpen aria-hidden="true" size={15} /></span>}
                <div><Link to={editorPath(book)}>{book.title}</Link><small>{book.slug}</small></div>
              </div></td>
              <td>{book.category || '—'}</td><td>{book.units ?? '—'}</td><td>{book.questions ?? '—'}</td>
              <td>{book.reading_access === 'free' ? 'Free' : 'Premium'}</td>
              <td><span className="books-badge" data-tone={statusTone(book.status)}>{book.status}</span></td>
              <td>{panel === 'reports' ? <BookAnalytics id={book.id} user={user} /> :
                <button type="button" onClick={() => { setError(''); setMenu(book); }} aria-label={'Actions for ' + book.title}>•••</button>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
      {result.next && <div className="books-actions"><button disabled={busy} onClick={() => run(async () => {
        const page = await requestBooks('list', { user, params: { ...filters, after: result.next } });
        setResult({ ...page, books: [...result.books, ...page.books.filter(book => !result.books.some(item => item.id === book.id))] });
      }, false)}>Load more books</button></div>}
    </>}
    {panel === 'categories' && <section className="books-panel">
      <h2>Categories</h2>
      {busy ? <p role="status">Loading categories…</p> : <ul className="books-block-index">
        {resource?.categories?.map(group => <li key={group.category}><button type="button" onClick={() => {
          setCategory(group.category);
          setParams(group.category ? { category: group.category } : {});
        }}><strong>{group.category || 'Uncategorized'}</strong><small>{group.books} books · {group.published} published</small></button></li>)}
      </ul>}
    </section>}
    {panel === 'pdf' && <section className="books-panel">
      <h2>PDF manager</h2>
      {busy ? <p role="status">Loading PDF jobs…</p> : !resource?.jobs?.length ? <p>No recent PDF jobs.</p> :
        <div className="books-table-wrap"><table className="books-table-grid">
          <thead><tr><th>Book</th><th>Version</th><th>State</th><th>Attempts</th></tr></thead>
          <tbody>{resource.jobs.map(job => <tr key={job.id + ':' + job.version}>
            <td><Link to={editorPath(job, 'pdf')}>{job.title}</Link></td><td>{job.version}</td><td>{job.state}</td><td>{job.attempts}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>}
    {panel === 'templates' && <TemplateLibrary user={user} />}
    {panel === 'media' && <MediaLibrary user={user} />}
    {panel === 'settings' && <ModuleSettings user={user} />}
    {error && !menu && <p role="alert">{error}</p>}
    {menu && <BookDialog title={menu.title} onClose={() => { if (!busy) setMenu(null); }}>
      {error && <p role="alert">{error}</p>}
      <div className="books-action-list">
        <Link to={editorPath(menu)}>Edit book / manage chapters</Link>
        <Link to={editorPath(menu, 'question')}>Add question</Link>
        <Link to={editorPath(menu, 'preview')}>Preview draft</Link>
        {menu.status === 'published' && <Link to={'/books/' + menu.slug}>View live book</Link>}
        <Link to={editorPath(menu, 'versions')}>Version history</Link>
        {['json', 'html'].map(format => <button key={format} type="button" disabled={busy} onClick={() => run(async () => {
          const { book } = await requestBooks('draft', { user, params: { id: menu.id } });
          downloadSource(bookToSource(book, format), book.slug, format);
        }, false)}>Export {format.toUpperCase()}</button>)}
        <button type="button" disabled={busy} onClick={() => run(async () => {
          const { book } = await requestBooks('draft', { user, params: { id: menu.id } });
          const slug = book.slug.slice(0, 80) + '-copy-' + newId().slice(0, 8);
          const { id } = await requestBooks('create', { user, body: { ...fields(book), slug,
            title: book.title.slice(0, 173) + ' (copy)', content: duplicateBookNode(book.content), templateId: '' } });
          navigate(editorPath({ id }));
        })}>Duplicate as draft</button>
        {menu.status !== 'archived' && <button type="button" disabled={busy} onClick={() => {
          if (window.confirm('Publish the saved draft?')) run(() => requestBooks('publish', { user, body: { id: menu.id, revision: menu.revision } }));
        }}>{menu.published_version ? 'Publish update' : 'Publish'}</button>}
        <button type="button" disabled={busy} onClick={() => {
          const [value, label] = statusActionFor(menu);
          if (window.confirm(label + '?')) run(() => status(menu, value));
        }}>{statusActionFor(menu)[1]}</button>
        <button type="button" disabled={busy} className="books-danger" onClick={() => { setDeleting(menu.id); setMenu(null); }}>Delete book</button>
      </div>
    </BookDialog>}
    {deleting && <DeleteBookDialog id={deleting} user={user} onClose={() => setDeleting(null)} onDeleted={() => {
      setDeleting(null);
      setRefresh(value => value + 1);
    }} />}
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
    {!bookId && <header className="books-admin-head"><h1>BookAdminX</h1><Link to="/books">Open library ↗</Link></header>}
    {create && <BooksNav panel="create" />}
    {error && <p role="alert">{error}</p>}
    {user && (create ? <CreateBook user={user} /> : bookId ?
      draft?.id === bookId ? <DraftEditor key={bookId} initial={draft} user={user} /> :
        !error && <p role="status">Loading draft...</p> : <AdminList user={user} />)}
  </main>;
}

