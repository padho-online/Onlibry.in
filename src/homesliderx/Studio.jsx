import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import MediaLibrary, { mediaUrl } from '../booksenginex/MediaLibrary';
import { useHomeEditorConfirmation } from '../components/useHomeEditorConfirmation';
import { Banner } from './Banner';
import Canvas from './Canvas';
import Inspector from './Inspector';
import SourceEditor from './SourceEditor';
import { Disclosure } from './Fields';
import { download } from './formats';
import { homeSlider, variableKeys } from './client';
import { BACKGROUND_FIELDS, DEVICES, MAX_ELEMENTS, TYPES, adaptLayout, defaults, emptyLayout, layoutAt, mediaIds, validateBanner, deviceAt } from './model';
import { MOBILE_PRESETS, mobileGeometry, optimizeMobileLayout } from './mobile';
import { PALETTE, brandElements } from './templates';
import { alignElements, cloneElements, elementName, insertElement, labelFor, movable, orderElements, selectedGroup } from './studio-tools';

function useAssetSources(user, ids) {
  const assets = useRef(new Map());
  const [result, setResult] = useState({ user, urls: {} });
  useEffect(() => {
    const entries = assets.current;
    return () => {
      for (const entry of entries.values()) {
        entry.controller.abort();
        if (entry.url) URL.revokeObjectURL(entry.url);
      }
      entries.clear();
    };
  }, [user]);
  useEffect(() => {
    const entries = assets.current;
    const wanted = new Set(ids ? ids.split(',') : []);
    for (const [id, entry] of entries) {
      if (wanted.has(id)) continue;
      entry.controller.abort();
      if (entry.url) URL.revokeObjectURL(entry.url);
      entries.delete(id);
    }
    if (!ids || !user) return;
    function publishSources() {
      setResult({ user, urls: Object.fromEntries([...entries].filter(([, entry]) => entry.url)
        .map(([id, entry]) => [id, entry.url])) });
    }
    for (const id of wanted) {
      if (entries.has(id)) continue;
      const controller = new AbortController();
      const entry = { controller, url: '' };
      entries.set(id, entry);
      async function load() {
        const token = await user.getIdToken();
        const response = await fetch(mediaUrl(id), { signal: controller.signal, headers: { Authorization: 'Bearer ' + token } });
        if (!response.ok) throw new Error('Image unavailable');
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        entry.url = URL.createObjectURL(blob);
        publishSources();
      }
      load().catch(() => {
        if (entries.get(id) === entry) entries.delete(id);
      });
    }
  }, [user, ids]);
  return ids && result.user === user ? result.urls : {};
}

export default function Studio({ user, banner, settings, change, clipboard, setClipboard, notify, library, openTemplates, saveBrand, toolbar }) {
  const [device, setDevice] = useState('desktop');
  const [mode, setMode] = useState('Visual');
  const [tool, setTool] = useState('Elements');
  const [selection, select] = useState([]);
  const [zoom, setZoom] = useState(100);
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(true);
  const [rulers, setRulers] = useState(true);
  const [preview, setPreview] = useState(false);
  const [viewport, setViewport] = useState(1440);
  const [mobilePreset, setMobilePreset] = useState('standard');
  const [mobileProposal, setMobileProposal] = useState(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [sourceDevice, setSourceDevice] = useState('desktop');
  const [target, setTarget] = useState(null);
  const [space, setSpace] = useState(720);
  const [variables, setVariables] = useState({});
  const [exporting, setExporting] = useState(false);
  const [confirm, confirmation] = useHomeEditorConfirmation();
  const container = useRef(null);
  const docking = useRef(null);
  const captureRef = useRef(null);
  const dragging = useRef(null);
  const previewWidth = Number(viewport) || MOBILE_PRESETS.standard.width;
  const screen = preview ? (mobileProposal ? 'mobile' : deviceAt(previewWidth, banner.layouts.custom?.minViewport)) : device;
  const layout = (mobileProposal && !showOriginal ? mobileProposal : null) || layoutAt(banner, screen);
  const mobilePreview = preview && (mobileProposal || previewWidth < DEVICES.tablet[2]);
  const previewGeometry = mobilePreview ? mobileGeometry(layout, settings, banner.slide) : null;
  const sources = useAssetSources(user, mediaIds(banner).sort().join(','));
  const keys = variableKeys([banner]);
  const current = selection.length === 1 ? layout.elements.find(element => element.id === selection[0]) : null;
  const unlocked = movable(layout.elements, selection);

  useLayoutEffect(() => {
    const node = container.current;
    if (!node) return;
    const measure = width => { if (width > 0) setSpace(Math.floor(width)); };
    measure(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [mode]);
  useEffect(() => {
    if (!keys) return;
    const controller = new AbortController();
    homeSlider('variables', { params: { keys }, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setVariables(result.values);
    }).catch(() => {});
    return () => controller.abort();
  }, [keys]);

  function setLayout(value, at = device) {
    change({ ...banner, layouts: { ...banner.layouts, [at]: value } });
  }
  const editable = layout.elements;
  const setElements = elements => setLayout({ ...layout, elements });
  function patchElement(key, value) {
    if (!current) return;
    setElements(editable.map(element => element.id === current.id ? { ...element, [key]: value } : element));
  }
  function add(type, fields) {
    if (!TYPES.includes(type)) return;
    const item = insertElement(editable, type, fields);
    if (!item) { notify('This layout has reached its element limit.'); return; }
    setElements([...editable, item]);
    select([item.id]);
    setMode('Visual');
    setPreview(false);
  }
  function remove() {
    if (!unlocked.length) return;
    const ids = unlocked.map(element => element.id);
    setElements(editable.filter(element => !ids.includes(element.id)));
    select(selection.filter(id => !ids.includes(id)));
  }
  function paste(items) {
    const clones = cloneElements(items, MAX_ELEMENTS - editable.length);
    if (!clones.length) return;
    setElements([...editable, ...clones]);
    select(clones.map(item => item.id));
  }
  function group(removeGroup = false) {
    if (!unlocked.length || (!removeGroup && unlocked.length < 2)) return;
    const id = removeGroup ? '' : crypto.randomUUID();
    setElements(editable.map(item => unlocked.includes(item) ? { ...item, group: id } : item));
  }
  function moveDevice(at) {
    setDevice(at);
    select([]);
    setTarget(null);
    if (!banner.layouts[at] && at === 'custom') setLayout(emptyLayout('custom'), at);
  }
  function copyLayout() {
    const source = layoutAt(banner, sourceDevice);
    const targetSize = banner.layouts[device] || emptyLayout(device);
    setLayout({ ...structuredClone(source), minViewport: targetSize.minViewport });
    select([]);
  }
  function reset() {
    confirm('Reset layout', 'Reset this layout? You can undo it.', () => {
      const layouts = { ...banner.layouts };
      if (device === 'desktop') layouts.desktop = emptyLayout();
      else delete layouts[device];
      if (device === 'custom') setDevice('desktop');
      change({ ...banner, layouts });
      select([]);
    });
  }
  function proposeMobile() {
    try {
      const checked = validateBanner(banner);
      const source = layoutAt(checked, 'mobile');
      const dims = MOBILE_PRESETS[mobilePreset] || source;
      const proposal = optimizeMobileLayout(checked.layouts.mobile || checked.layouts.desktop, dims);
      if (!proposal) throw new Error('The content does not fit this mobile preset. Enter a taller custom canvas and try again.');
      setMobileProposal(proposal);
      setShowOriginal(false);
      setViewport(MOBILE_PRESETS.standard.width);
      setPreview(true);
    } catch (error) { notify(error.message); }
  }
  function closeProposal() {
    setMobileProposal(null);
    setPreview(false);
  }
  function applyMobileProposal() {
    const contents = captureRef.current?.querySelectorAll('.hs-element-content');
    if ([...(contents || [])].some(item => !item.querySelector('img,video') &&
      (item.scrollHeight > item.clientHeight + 2 || item.scrollWidth > item.clientWidth + 2))) {
      notify('Some text does not fit in this preview. Choose a taller custom layout or shorten the copy before applying.');
      return;
    }
    setLayout(mobileProposal, 'mobile');
    setDevice('mobile');
    select([]);
    closeProposal();
  }
  function selectAsset(asset) {
    if (target?.element) {
      setElements(editable.map(item => item.id === target.element ? { ...item, asset: asset.id, src: '', alt: item.alt || asset.name } : item));
    } else if (target?.background !== undefined && layout.backgrounds[target.background]) {
      setLayout({ ...layout, backgrounds: layout.backgrounds.map((item, i) => i === target.background ? { ...item, asset: asset.id, src: '' } : item) });
    } else add('image', { name: asset.name, alt: asset.name, asset: asset.id });
    setTarget(null);
  }
  function selectLayer(event, item) {
    const group = selectedGroup(editable, item.id);
    if (!(event.shiftKey || event.ctrlKey || event.metaKey)) { select(group); return; }
    select(group.every(id => selection.includes(id)) ? selection.filter(id => !group.includes(id)) : [...new Set([...selection, ...group])]);
  }
  function layerDrop(event, item) {
    event.preventDefault();
    const from = editable.findIndex(element => element.id === dragging.current);
    const to = editable.indexOf(item);
    if (from < 0 || from === to || editable[from].locked) return;
    const next = [...editable];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setElements(next);
  }
  function shortcuts(event) {
    if (event.target.closest('input, textarea, select, [contenteditable]')) return;
    const control = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (control && key === 's') { event.preventDefault(); toolbar.save(); return; }
    if (!mobileProposal && control && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) toolbar.redo();
      else toolbar.undo();
      return;
    }
    if (preview || mode !== 'Visual') return;
    if (control && key === 'a') { event.preventDefault(); select(editable.map(item => item.id)); }
    if (control && key === 'c' && selection.length) { event.preventDefault(); setClipboard(editable.filter(item => selection.includes(item.id))); }
    if (control && key === 'v' && clipboard.length) { event.preventDefault(); paste(clipboard); }
    if (control && key === 'd' && selection.length) { event.preventDefault(); paste(editable.filter(item => selection.includes(item.id))); }
    if (control && key === 'g') { event.preventDefault(); group(event.shiftKey); }
    if (key === 'escape') select([]);
    if (['delete', 'backspace'].includes(key) && unlocked.length) { event.preventDefault(); remove(); }
    const move = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (move && unlocked.length) {
      event.preventDefault();
      const units = event.shiftKey ? 10 : 1;
      setElements(editable.map(item => unlocked.includes(item) ? { ...item,
        x: Math.min(4096, Math.max(-4096, item.x + move[0] * units)),
        y: Math.min(4096, Math.max(-4096, item.y + move[1] * units)) } : item));
    }
  }
  async function exportImage(format) {
    if (!captureRef.current) return;
    setExporting(true);
    try {
      validateBanner(banner);
      const { default: html2canvas } = await import('html2canvas');
      const node = captureRef.current;
      const raster = await html2canvas(node, { useCORS: true, backgroundColor: null, scale: Math.min(4, layout.width / node.clientWidth),
        onclone(document) { document.querySelectorAll('video').forEach(video => video.remove()); } });
      const blob = await new Promise(resolve => raster.toBlob(resolve, 'image/' + format, .92));
      if (!blob || blob.type !== 'image/' + format) throw new Error('The browser cannot export this image format.');
      download('onlibry-banner.' + format, blob);
      notify('Exported the current layout. Video and interactive behavior are excluded.');
    } catch (error) { notify(error.message); }
    finally { setExporting(false); }
  }
  function setToolTab(next) { setTool(next); setTarget(null); }
  const previewSlot = mobilePreview ? Math.min(previewWidth, settings?.maxWidth || Infinity) -
    2 * ((settings?.padding || 0) + (settings?.border || 0)) : previewWidth;
  const fit = Math.max(1, Math.min(space - 40, preview ? previewSlot : Number(layout.width) || 390));
  const canvasWidth = preview ? fit : Math.round(fit * zoom / 100);

  return <section className="hs-studio" ref={docking} onKeyDown={shortcuts} aria-label="Visual Banner Studio">
    {confirmation}
    <div className="hs-studio-toolbar">
      <div className="hs-actions">
        <button type="button" className="hs-primary" disabled={toolbar.busy} onClick={toolbar.save}>Save draft</button>
        <button type="button" disabled={Boolean(mobileProposal) || !toolbar.canUndo} onClick={toolbar.undo}>Undo</button>
        <button type="button" disabled={Boolean(mobileProposal) || !toolbar.canRedo} onClick={toolbar.redo}>Redo</button>
        <button type="button" aria-pressed={preview} onClick={() => {
          if (preview) closeProposal();
          else { setViewport(DEVICES[device]?.[0] || layout.width); setPreview(true); }
          setMode('Visual');
        }}>Preview</button>
        <button type="button" className="hs-primary" disabled={toolbar.busy || Boolean(mobileProposal)} onClick={toolbar.publish}>Publish / schedule</button>
        <button type="button" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : docking.current.requestFullscreen()).catch(error => notify(error.message))}>Fullscreen</button>
      </div>
      <input aria-label="Banner title" className="hs-title-input" value={banner.title} maxLength={120}
        onChange={event => change({ ...banner, title: event.target.value })} />
      <div className="hs-actions" aria-label="Editor modes">{['Visual', 'JSON', 'HTML'].map(item =>
        <button type="button" aria-pressed={mode === item} key={item} onClick={() => { setMode(item); closeProposal(); }}>{item}</button>)}</div>
    </div>
    {mode !== 'Visual' ? <SourceEditor mode={mode} key={mode} banner={banner} apply={change} notify={notify}
      device={device} sources={sources} variables={variables} /> : <>
      <div className="hs-device-toolbar hs-actions">
        {preview ? <label>Preview viewport <input type="number" min="240" max={mobileProposal ? DEVICES.tablet[2] - 1 : 3840}
          value={viewport} onChange={event => setViewport(event.target.value)} /> px · {screen}</label> :
          <>
            <div className="hs-actions" aria-label="Editing device">{[...Object.keys(DEVICES), 'custom'].map(item =>
              <button key={item} type="button" aria-pressed={device === item} onClick={() => moveDevice(item)}>{labelFor(item)}</button>)}</div>
            <label>Zoom <select aria-label="Canvas zoom" value={zoom} onChange={event => setZoom(Number(event.target.value))}>
              {[50, 75, 100, 125, 150, 200].map(value => <option key={value} value={value}>{value === 100 ? 'Fit' : value + '%'}</option>)}
            </select></label>
            <label><input type="checkbox" checked={grid} onChange={event => setGrid(event.target.checked)} /> Grid</label>
            <label><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} /> Snap</label>
            <label><input type="checkbox" checked={rulers} onChange={event => setRulers(event.target.checked)} /> Rulers</label>
          </>}
        <button type="button" disabled={exporting} onClick={() => exportImage('png')}>PNG</button>
        <button type="button" disabled={exporting} onClick={() => exportImage('webp')}>WebP</button>
      </div>
      {mobileProposal && <div className="hs-actions hs-layout-tools" aria-label="Mobile optimization preview">
        <small>{showOriginal ? 'Original' : 'Optimized'} · {layout.width} × {layout.height}. Decorative layers can be restored in Layers.</small>
        <button type="button" onClick={() => setShowOriginal(value => !value)}>{showOriginal ? 'Show optimized' : 'Show original'}</button>
        <button type="button" className="hs-primary" disabled={showOriginal} onClick={applyMobileProposal}>Apply optimized layout</button>
        <button type="button" onClick={closeProposal}>Cancel optimization</button>
      </div>}
      {!preview && <div className="hs-actions hs-layout-tools">
        {device !== 'mobile' && <button type="button" onClick={() => {
          if (device === 'desktop') {
            const layouts = { ...banner.layouts };
            for (const at of ['laptop', 'tablet']) layouts[at] = adaptLayout(layout, at);
            change({ ...banner, layouts });
          } else setLayout(adaptLayout(banner.layouts.desktop, device));
          select([]);
        }}>Auto Responsive</button>}
        {device === 'mobile' && <>
          <label>Mobile preset <select value={mobilePreset} onChange={event => setMobilePreset(event.target.value)}>
            <option value="compact">Compact (390 × 160)</option>
            <option value="standard">Standard (390 × 192)</option>
            <option value="custom">Custom (current dimensions)</option>
          </select></label>
          <button type="button" onClick={proposeMobile}>Optimize Mobile Layout</button>
        </>}
        <label>Copy from <select aria-label="Copy layout from" value={sourceDevice} onChange={event => setSourceDevice(event.target.value)}>
          {Object.keys(banner.layouts).map(item => <option key={item} value={item}>{labelFor(item)}</option>)}
        </select></label>
        <button type="button" disabled={sourceDevice === device} onClick={copyLayout}>Copy layout</button>
        <button type="button" onClick={reset}>Reset layout</button>
        <small>{layout.width} × {layout.height}{banner.layouts[device] ? '' : ' · inherited from desktop'}</small>
      </div>}
      <div className={'hs-studio-main' + (preview ? ' hs-preview' : '')}>
        {!preview && <aside className="hs-tools" aria-label="Studio tools">
          <div className="hs-actions">{['Elements', 'Layers', 'Media', 'Brand Kit'].map(item =>
            <button key={item} type="button" aria-pressed={item === tool} onClick={() => setToolTab(item)}>{item}</button>)}
            <button type="button" onClick={openTemplates}>Templates</button></div>
          {tool === 'Elements' && <div className="hs-elements">{TYPES.map(type =>
            <button type="button" draggable key={type} onDragStart={event => event.dataTransfer.setData('application/x-homesliderx-element', type)}
              onClick={() => add(type, type === 'icon' ? { icon: '✦' } : undefined)}>{labelFor(type)}</button>)}</div>}
          {tool === 'Layers' && <ol className="hs-layers">
            {[...editable].reverse().map(element => <li key={element.id} draggable={!element.locked}
              onDragStart={() => { dragging.current = element.id; }} onDragOver={event => event.preventDefault()}
              onDrop={event => layerDrop(event, element)}>
              <button type="button" aria-pressed={selection.includes(element.id)} onClick={event => selectLayer(event, element)}>{elementName(element)}</button>
              <button type="button" aria-label={element.hidden ? 'Show ' + elementName(element) : 'Hide ' + elementName(element)}
                disabled={element.locked} onClick={() => setElements(editable.map(item => item.id === element.id ? { ...item, hidden: !item.hidden } : item))}>{element.hidden ? 'Show' : 'Hide'}</button>
              <button type="button" aria-label={(element.locked ? 'Unlock ' : 'Lock ') + elementName(element)}
                onClick={() => setElements(editable.map(item => item.id === element.id ? { ...item, locked: !item.locked } : item))}>{element.locked ? 'Unlock' : 'Lock'}</button>
            </li>)}
          </ol>}
          {tool === 'Media' && <div className="hs-media-picker">
            {target && <p>Choose an image to replace the current {target.element ? 'element' : 'background'}.</p>}
            <MediaLibrary user={user} select={selectAsset} allowRetire={false} />
          </div>}
          {tool === 'Brand Kit' && <>
            <div className="hs-actions">{PALETTE.map(color => <button key={color} className="hs-swatch" type="button" aria-label={'Apply brand color ' + color}
              style={{ background: color }} onClick={() => current && !current.locked ? patchElement('color', color) :
                setLayout({ ...layout, backgrounds: [{ ...(layout.backgrounds[0] || defaults(BACKGROUND_FIELDS)), fill: color }, ...layout.backgrounds.slice(1)] })} />)}</div>
            <div className="hs-elements">{brandElements().map(item => <button key={item.name} type="button" onClick={() => paste([item])}>{item.name}</button>)}
              <button type="button" onClick={() => setLayout({ ...layout, backgrounds: [{ ...defaults(BACKGROUND_FIELDS), gradient: 'linear',
                fill: '#064e3b', gradientEnd: '#059669' }, ...layout.backgrounds.slice(1)] })}>Apply emerald gradient</button>
              {library.filter(item => item.kind === 'brand').map(item => <button type="button" key={item.id} onClick={() => paste(item.content.layouts.desktop.elements)}>{item.name}</button>)}
              <button type="button" disabled={!selection.length} onClick={() =>
                saveBrand(editable.filter(item => selection.includes(item.id)))}>Save selected group to Brand Kit</button>
            </div>
          </>}
        </aside>}
        <div className="hs-workplane" ref={container} tabIndex={0} aria-label="Canvas and selection">
          {!preview && selection.length > 0 && <Disclosure title={selection.length + ' selected'} initial>
            <div className="hs-actions hs-edit-actions">
              <button type="button" onClick={() => { setClipboard(editable.filter(item => selection.includes(item.id))); notify('Copied selected elements'); }}>Copy</button>
              <button type="button" onClick={() => paste(clipboard)} disabled={!clipboard.length}>Paste</button>
              <button type="button" onClick={() => paste(editable.filter(item => selection.includes(item.id)))}>Duplicate</button>
              <button type="button" disabled={!unlocked.length} onClick={remove}>Delete elements</button>
              <button type="button" disabled={unlocked.length < 2} onClick={() => group()}>Group</button>
              <button type="button" disabled={!unlocked.some(item => item.group)} onClick={() => group(true)}>Ungroup</button>
              <select aria-label="Change layer order" value="" disabled={!unlocked.length} onChange={event => setElements(orderElements(editable, selection, event.target.value))}>
                <option value="" disabled>Layer order</option>{['front', 'forward', 'backward', 'back'].map(value => <option key={value}>{value}</option>)}
              </select>
              <select aria-label="Align elements" value="" disabled={unlocked.length < 2} onChange={event => setElements(alignElements(editable, selection, event.target.value))}>
                <option value="" disabled>Align / distribute</option>{['left', 'center', 'right', 'top', 'middle', 'bottom', 'space-x', 'space-y'].map(value =>
                  <option key={value} disabled={value.startsWith('space') && unlocked.length < 3}>{value}</option>)}
              </select>
            </div>
          </Disclosure>}
          {!preview && !selection.length && <button type="button" disabled={!clipboard.length} onClick={() => paste(clipboard)}>Paste elements</button>}
          <Canvas banner={banner} layout={layout} zoom={canvasWidth} grid={grid} snap={snap} rulers={rulers} preview={preview}
            selection={selection} select={select} apply={setLayout} sources={sources} variables={variables} mobileGeometry={previewGeometry}
            add={add} captureRef={captureRef} />
        </div>
        {!preview && <Inspector key={device + (current?.id || '')} banner={banner} layout={layout} device={device} selected={current}
          setLayout={setLayout} patchElement={patchElement} updateBanner={change} variables={variables}
          mediaTarget={value => { setTarget(value); setTool('Media'); }} />}
      </div>
    </>}
  </section>;
}

export function TemplatePreview({ banner, device, width = 380, user }) {
  const sources = useAssetSources(user, mediaIds(banner).sort().join(','));
  return <div className="hs-template-preview" style={{ '--hs-preview-width': width + 'px' }}>
    <Banner banner={banner} layout={layoutAt(banner, device)} sources={sources} editor />
  </div>;
}
