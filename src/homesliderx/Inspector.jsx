import { useRef, useState } from 'react';
import { requestBooks } from '../booksenginex/client';
import { getFilesFromD1, getMockTestsFromD1, getQuizzesFromD1 } from '../services/d1Service';
import { BACKGROUND_FIELDS, ELEMENT_FIELDS, LAYOUT_FIELDS, defaults } from './model';
import { Disclosure, Fields } from './Fields';
import { LINK_DESTINATIONS } from './templates';
import { contrast, elementName } from './studio-tools';
import { VARIABLES } from './client';

const richFields = {
  text: { type: 'text', base: '', max: 1000, multiline: true }, href: { type: 'url', base: '' },
  bold: { type: 'checkbox', base: false }, italic: { type: 'checkbox', base: false }, underline: { type: 'checkbox', base: false },
  strike: { type: 'checkbox', base: false }, newTab: { type: 'checkbox', base: false }, color: { type: 'color', base: '' }
};

export function LinkPicker({ onPick }) {
  const [term, setTerm] = useState('');
  const [kind, setKind] = useState('page');
  const [result, setResult] = useState(null);
  const [status, setStatus] = useState('');
  const requestVersion = useRef(0);
  const query = term.trim().toLowerCase();
  async function search(event) {
    event.preventDefault();
    if (kind === 'page') return;
    const version = ++requestVersion.current;
    setStatus('Searching…');
    try {
      let rows = [];
      if (kind === 'book') {
        const data = await requestBooks('catalog', { params: { q: term.trim() } });
        rows = (data.books || []).map(item => [item.title, '/books/' + encodeURIComponent(item.slug)]);
      } else if (kind === 'file') {
        const data = await getFilesFromD1(1, 20, term.trim());
        rows = (data.files || []).map(item => [item.name, '/viewer/' + encodeURIComponent(item.id)]);
      } else if (kind === 'mock' || kind === 'quiz') {
        const quizzes = kind === 'quiz';
        const items = await (quizzes ? getQuizzesFromD1() : getMockTestsFromD1());
        rows = items.map(item => [item.title || item.name, (quizzes ? '/quiz/' : '/mock-test/') + encodeURIComponent(item.name)])
          .filter(([name]) => name?.toLowerCase().includes(query));
      }
      if (version !== requestVersion.current) return;
      setResult(rows.slice(0, 20));
      setStatus(rows.length ? '' : 'No matching destinations');
    } catch (error) { if (version === requestVersion.current) setStatus(error.message); }
  }
  const rows = kind === 'page' ? LINK_DESTINATIONS.filter(([name, href]) => (name + href).toLowerCase().includes(query)) : result;
  return <div className="hs-picker">
    <form className="hs-actions" onSubmit={search}>
      <select aria-label="Link category" value={kind} onChange={event => {
        requestVersion.current++;
        setKind(event.target.value);
        setResult(null);
        setStatus('');
      }}>
        <option value="page">Pages and collections</option><option value="book">Books</option><option value="file">Files</option>
        <option value="mock">Mock tests</option><option value="quiz">Quizzes</option>
      </select>
      <input aria-label="Search destinations" value={term} onChange={event => setTerm(event.target.value)} />
      {kind !== 'page' && <button type="submit">Search</button>}
    </form>
    {status && <p role="status">{status}</p>}
    <ul className="hs-link-list">{(rows || []).map(([name, href]) => <li key={href}><button type="button" onClick={() => onPick(href)}>{name}</button></li>)}</ul>
  </div>;
}

export function VariablePicker({ fallback, patch, insert, live }) {
  const [term, setTerm] = useState('');
  return <div className="hs-picker">
    <input aria-label="Search variables" value={term} onChange={event => setTerm(event.target.value)} />
    {Object.entries(VARIABLES).filter(([key, [description]]) => (key + description).toLowerCase().includes(term.toLowerCase())).map(([key, [description, sample]]) =>
      <div className="hs-variable" key={key}>
        <button type="button" onClick={() => insert('{{' + key + '}}')}>{key}</button>
        <small>{description} · {Object.hasOwn(live, key) ? 'Live ' + live[key] : 'Example ' + sample}</small>
        <input aria-label={'Fallback for ' + key} value={fallback[key] || ''} placeholder="Fallback value" maxLength={120} onChange={event => patch(key, event.target.value)} />
      </div>)}
  </div>;
}

export default function Inspector({ layout, device, selected, setLayout, patchElement, mediaTarget, variables, banner, updateBanner }) {
  const [index, setIndex] = useState(0);
  const layerIndex = Math.min(index, layout.backgrounds.length - 1);
  const layer = layout.backgrounds[layerIndex];
  const patchBackground = (key, value) => setLayout({ ...layout,
    backgrounds: layout.backgrounds.map((item, i) => i === layerIndex ? { ...item, [key]: value } : item) });
  const shiftBackground = direction => {
    const backgrounds = [...layout.backgrounds];
    const at = layerIndex + direction;
    [backgrounds[at], backgrounds[layerIndex]] = [backgrounds[layerIndex], backgrounds[at]];
    setIndex(at);
    setLayout({ ...layout, backgrounds });
  };
  const editable = selected && !selected.locked;
  const type = selected?.type;
  const text = ['heading', 'paragraph', 'rich', 'link', 'button', 'card', 'badge', 'icon', 'countdown', 'variable'].includes(type);
  const ratio = text && contrast(selected.color, selected.fill || layout.backgrounds[0]?.fill || '#12372d');
  const required = text && (selected.fontSize >= 24 || (selected.fontSize >= 18.66 && selected.weight >= 700)) ? 3 : 4.5;
  return <aside className="hs-inspector" aria-label="Banner properties">
    {selected && <>
      <h3>{elementName(selected)}</h3>
      {selected.locked ? <button type="button" onClick={() => patchElement('locked', false)}>Unlock element</button> : <>
        <Disclosure title="Content and placement" initial>
          <Fields fields={ELEMENT_FIELDS.Content} data={selected} onChange={patchElement}
            omit={['text', 'target', 'pattern', 'shape'].filter(key => key === 'text' ? !text : key === 'target' ? type !== 'countdown' : type !== key)} />
          <Fields fields={ELEMENT_FIELDS.Placement} data={selected} onChange={patchElement} omit={['group']} />
        </Disclosure>
        <Disclosure title="Appearance">
          <Fields fields={ELEMENT_FIELDS.Appearance} data={selected} onChange={patchElement} />
          {Boolean(ratio) && <p className={ratio < required ? 'hs-warning' : ''}>Base color contrast {ratio.toFixed(2)}:1. Check gradients and media visually.</p>}
        </Disclosure>
        {text && <Disclosure title="Typography"><Fields fields={ELEMENT_FIELDS.Typography} data={selected} onChange={patchElement} /></Disclosure>}
        {['image', 'svg', 'qr', 'video'].includes(type) && <Disclosure title="Image or video" initial>
          <Fields fields={ELEMENT_FIELDS.Media} data={selected} onChange={patchElement} omit={['asset']} />
          {type === 'qr' && <p>Choose a QR image with the encoded destination already in the artwork.</p>}
          {type !== 'video' && <button type="button" onClick={() => mediaTarget({ element: selected.id })}>{selected.asset ? 'Replace library image' : 'Choose library image'}</button>}
          {selected.asset && <button type="button" onClick={() => patchElement('asset', '')}>Clear library image</button>}
        </Disclosure>}
        {['button', 'icon'].includes(type) && <Disclosure title={type === 'button' ? 'Button states' : 'Icon glyph'}>
          <Fields fields={ELEMENT_FIELDS.Button} data={selected} onChange={patchElement}
            omit={type === 'icon' ? Object.keys(ELEMENT_FIELDS.Button).filter(key => key !== 'icon') : []} />
        </Disclosure>}
        {type !== 'video' && <Disclosure title="Link" initial={type === 'button' || type === 'link'}>
          <Fields fields={ELEMENT_FIELDS.Link} data={selected} onChange={patchElement} />
          <LinkPicker onPick={href => patchElement('href', href)} />
        </Disclosure>}
        {type === 'rich' && <Disclosure title="Rich-text runs" initial>
          {(selected.runs || []).map((run, at) => <div className="hs-run" key={at}>
            <Fields fields={richFields} data={run} onChange={(key, value) => patchElement('runs',
              selected.runs.map((item, index) => at === index ? { ...item, [key]: value } : item))} />
            <button type="button" onClick={() => patchElement('runs', selected.runs.filter((_, index) => at !== index))}>Remove run</button>
          </div>)}
          <button type="button" disabled={(selected.runs?.length || 0) >= 24}
            onClick={() => patchElement('runs', [...(selected.runs || []), { text: selected.runs?.length ? '' : selected.text }])}>Add formatted run</button>
        </Disclosure>}
        {text && <Disclosure title="Dynamic variables">
          <VariablePicker live={variables} fallback={banner.fallbacks} patch={(key, value) =>
            updateBanner({ ...banner, fallbacks: { ...banner.fallbacks, [key]: value } })}
            insert={value => {
              if (type === 'rich' && selected.runs?.length) {
                patchElement('runs', selected.runs.map((run, at) => at === selected.runs.length - 1 ? { ...run, text: run.text + value } : run));
              } else patchElement('text', selected.text + value);
            }} />
        </Disclosure>}
      </>}
    </>}
    <Disclosure title="Canvas dimensions" initial={!editable}>
      <Fields fields={LAYOUT_FIELDS} data={layout} omit={device === 'custom' ? [] : ['minViewport']}
        onChange={(key, value) => setLayout({ ...layout, [key]: value })} />
    </Disclosure>
    <Disclosure title="Background layers" initial={!selected}>
      <div className="hs-actions">
        <button type="button" disabled={layout.backgrounds.length >= 6} onClick={() => {
          setIndex(layout.backgrounds.length);
          setLayout({ ...layout, backgrounds: [...layout.backgrounds, defaults(BACKGROUND_FIELDS)] });
        }}>Add background</button>
        {layer && <>
          <select aria-label="Background layer" value={layerIndex} onChange={event => setIndex(Number(event.target.value))}>
            {layout.backgrounds.map((item, i) => <option key={i} value={i}>Layer {i + 1} · {item.kind}</option>)}
          </select>
          <button type="button" disabled={layerIndex === 0} onClick={() => shiftBackground(-1)}>Send back</button>
          <button type="button" disabled={layerIndex === layout.backgrounds.length - 1} onClick={() => shiftBackground(1)}>Bring forward</button>
          <button type="button" onClick={() => setLayout({ ...layout, backgrounds: layout.backgrounds.filter((_, i) => i !== layerIndex) })}>Remove layer</button>
        </>}
      </div>
      {layer && <>
        <Fields fields={BACKGROUND_FIELDS} data={layer} onChange={patchBackground}
          omit={['asset', 'alt', ...(layer.kind === 'image' || layer.kind === 'video' ? [] : Object.keys(ELEMENT_FIELDS.Media))]} />
        {layer.kind === 'image' && <>
          <button type="button" onClick={() => mediaTarget({ background: layerIndex })}>{layer.asset ? 'Replace background image' : 'Choose background image'}</button>
          {layer.asset && <button type="button" onClick={() => patchBackground('asset', '')}>Clear background image</button>}
        </>}
      </>}
    </Disclosure>
  </aside>;
}
