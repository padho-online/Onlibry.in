import { useRef, useState } from 'react';
import { Banner } from './Banner';
import { elementName, movable, selectedGroup } from './studio-tools';

const bounded = (value, min = -4096, max = 4096) => Math.max(min, Math.min(max, Math.round(value)));

export default function Canvas({ banner, layout, zoom, grid, snap, rulers, preview, selection, select, apply, sources, variables, add, captureRef, mobileGeometry, frame }) {
  const stage = useRef(null);
  const gesture = useRef(null);
  const [live, setLive] = useState(null);
  const [guides, setGuides] = useState({});
  const displayed = live || layout;
  function start(event, item, action) {
    if (preview || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const group = selectedGroup(layout.elements, item.id);
    const extended = event.shiftKey || event.ctrlKey || event.metaKey;
    const include = group.some(id => !selection.includes(id));
    const ids = extended ? include ? [...new Set([...selection, ...group])] : selection.filter(id => !group.includes(id))
      : selection.includes(item.id) ? selection : group;
    select(ids);
    if (extended || item.locked) return;
    const box = stage.current.getBoundingClientRect();
    gesture.current = { item, action, ids, x: event.clientX, y: event.clientY, box, pointer: event.pointerId, base: layout };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event) {
    const change = gesture.current;
    if (!change || event.pointerId !== change.pointer) return;
    const { item, box, action, ids, base } = change;
    const sx = base.width / box.width, sy = base.height / box.height;
    const dx = (event.clientX - change.x) * sx;
    const dy = (event.clientY - change.y) * sy;
    if (!change.changed && Math.hypot(dx, dy) < 2) return;
    let patch;
    if (action === 'resize') patch = { w: bounded(item.w + dx, 8, 4096), h: bounded(item.h + dy, 8, 2400) };
    else if (action === 'rotate') {
      const cx = box.left + (item.x + item.w / 2 + layout.padding) / sx;
      const cy = box.top + (item.y + item.h / 2 + layout.padding) / sy;
      const startAngle = Math.atan2(change.y - cy, change.x - cx);
      let angle = (item.rotation + (Math.atan2(event.clientY - cy, event.clientX - cx) - startAngle) * 180 / Math.PI) % 360;
      if (snap || event.shiftKey) angle = Math.round(angle / 15) * 15;
      patch = { rotation: bounded(angle, -360, 360) };
    }
    let x = item.x + dx;
    let y = item.y + dy;
    const lines = {};
    if (action === 'move' && snap) {
      const extra = base.elements.filter(element => !ids.includes(element.id) && !element.hidden);
      const vertical = [0, base.width / 2, base.width, ...extra.flatMap(element => [element.x, element.x + element.w / 2, element.x + element.w])];
      const horizontal = [0, base.height / 2, base.height, ...extra.flatMap(element => [element.y, element.y + element.h / 2, element.y + element.h])];
      for (const [axis, value, size, edges] of [['x', x, item.w, vertical], ['y', y, item.h, horizontal]]) {
        const candidates = edges.flatMap(edge => [0, size / 2, size].map(offset => ({ edge, difference: edge - (value + offset) })));
        candidates.sort((a, b) => Math.abs(a.difference) - Math.abs(b.difference));
        const near = candidates[0];
        const locked = near && Math.abs(near.difference) < 7;
        const next = locked ? value + near.difference : Math.round(value / 8) * 8;
        if (locked) lines[axis] = near.edge;
        if (axis === 'x') x = next;
        else y = next;
      }
    }
    const unlocked = new Set(movable(base.elements, ids).map(element => element.id));
    const items = base.elements.map(element => {
      if (action === 'move' && unlocked.has(element.id)) return {
        ...element, x: bounded(element.x + x - item.x), y: bounded(element.y + y - item.y)
      };
      return patch && element.id === item.id ? { ...element, ...patch } : element;
    });
    change.changed = { ...base, elements: items };
    setLive(change.changed);
    setGuides(lines);
  }
  function end(event) {
    const change = gesture.current;
    if (!change || change.pointer !== event.pointerId) return;
    if (change.changed && event.type !== 'pointercancel') apply(change.changed);
    gesture.current = null;
    setLive(null);
    setGuides({});
  }
  function drop(event) {
    const type = event.dataTransfer.getData('application/x-homesliderx-element');
    if (!type || preview) return;
    event.preventDefault();
    const box = stage.current.getBoundingClientRect();
    add(type, { x: bounded((event.clientX - box.x) * layout.width / box.width - layout.padding),
      y: bounded((event.clientY - box.y) * layout.height / box.height - layout.padding) });
  }
  const events = { onPointerMove: move, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end };
  const editing = !preview;
  const major = Math.max(1, Math.floor(layout.width / 100) + 1);
  const minor = Math.max(1, Math.floor(layout.height / 100) + 1);
  return <div className="hs-canvas-wrap">
    <div className="hs-canvas-outer" style={{ width: zoom + 'px' }}>
      {editing && rulers && <div className="hs-ruler horizontal" aria-hidden="true">{Array.from({ length: major }, (_, i) =>
        <span key={i} style={{ left: i * 10000 / layout.width + '%' }}>{i * 100}</span>)}</div>}
      <div className="hs-canvas" ref={stage}
        onDragOver={event => { if (editing && event.dataTransfer.types.includes('application/x-homesliderx-element')) event.preventDefault(); }}
        onDrop={drop} onPointerDown={event => { if (editing && event.button === 0) select([]); }}>
        {editing && rulers && <div className="hs-ruler vertical" aria-hidden="true">{Array.from({ length: minor }, (_, i) =>
          <span key={i} style={{ top: i * 10000 / layout.height + '%' }}>{i * 100}</span>)}</div>}
        <div style={mobileGeometry ? { containerType: 'inline-size' } : undefined}>
          <div className={mobileGeometry ? 'hs-mobile-slot' : undefined}
            style={mobileGeometry ? { '--hs-mobile-stage-height': mobileGeometry.height } : undefined}>
            <div ref={captureRef} className={mobileGeometry ? 'hs-mobile-art' : undefined} style={{ maxWidth: mobileGeometry?.maxWidth }}>
              <Banner banner={banner} layout={displayed} editor={editing} sources={sources} eager variables={variables}
                frame={editing ? undefined : frame} />
            </div>
          </div>
        </div>
        {editing && grid && <div className="hs-grid" style={{ backgroundSize: 800 / layout.width + '% ' + 800 / layout.height + '%' }} />}
        {editing && displayed.elements.filter(element => !element.hidden).map(element => {
          const picked = selection.includes(element.id);
          return <div className={'hs-hit' + (picked ? ' is-selected' : '')} key={element.id}
            style={{ left: (element.x + layout.padding) / layout.width * 100 + '%', top: (element.y + layout.padding) / layout.height * 100 + '%',
              width: element.w / layout.width * 100 + '%', height: element.h / layout.height * 100 + '%', rotate: element.rotation + 'deg' }}>
            <button className="hs-hit-target" type="button" aria-label={'Select ' + elementName(element)} aria-pressed={picked}
              onPointerDown={event => start(event, element, 'move')} {...events}
              onClick={event => { if (!event.detail) select(selectedGroup(layout.elements, element.id)); }} />
            {picked && selection.length === 1 && !element.locked && <>
              <button className="hs-handle hs-resize" type="button" aria-label="Drag to resize" onPointerDown={event => start(event, element, 'resize')} {...events} />
              <button className="hs-handle hs-rotate" type="button" aria-label="Drag to rotate" onPointerDown={event => start(event, element, 'rotate')} {...events} />
            </>}
          </div>;
        })}
        {guides.x !== undefined && <div className="hs-guide hs-guide-x" style={{ left: guides.x / layout.width * 100 + '%' }} />}
        {guides.y !== undefined && <div className="hs-guide hs-guide-y" style={{ top: guides.y / layout.height * 100 + '%' }} />}
      </div>
    </div>
  </div>;
}
