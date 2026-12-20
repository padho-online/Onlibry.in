import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './HomeEditorDialog.css';

export default function HomeEditorDialog({ title, onClose, children, actions, busy = false }) {
  const id = useId();
  const dialog = useRef(null);
  const startedOutside = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    node.querySelector('[data-initial-focus]')?.focus({ preventScroll: true });
    return () => node.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="home-editor-dialog" aria-labelledby={id}
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onPointerDown={event => { startedOutside.current = event.target === event.currentTarget; }}
      onClick={event => {
        if (startedOutside.current && event.target === event.currentTarget && !busy) onClose();
        startedOutside.current = false;
      }}>
      <div className="home-editor-dialog-frame">
        <header className="home-editor-dialog-header">
          <h2 id={id} className="text-lg font-bold">{title}</h2>
          <button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}>×</button>
        </header>
        <div className="home-editor-dialog-content">{children}</div>
        {actions && <footer className="home-editor-dialog-actions">{actions}</footer>}
      </div>
    </dialog>,
    document.body
  );
}
