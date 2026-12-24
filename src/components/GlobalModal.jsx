import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './GlobalModal.css';

const widths = {
  small: 'global-modal--small',
  medium: 'global-modal--medium',
  large: 'global-modal--large',
  xlarge: 'global-modal--xlarge',
  fullscreen: 'global-modal--fullscreen'
};

/** A body-portal modal using the browser's top layer and native dialog semantics. */
export default function GlobalModal({
  title,
  onClose,
  children,
  actions,
  size = 'medium',
  busy = false,
  closeOnBackdrop = true,
  labelledBy,
  className = ''
}) {
  const generatedId = useId();
  const dialog = useRef(null);
  const startedOutside = useRef(false);
  const titleId = labelledBy || generatedId;

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return undefined;
    if (!node.open) node.showModal();
    node.querySelector('[data-initial-focus]')?.focus({ preventScroll: true });
    return () => {
      if (node.open) node.close();
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      className={`global-modal ${widths[size] || widths.medium} ${className}`}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : 'Dialog'}
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onClose?.();
      }}
      onPointerDown={event => { startedOutside.current = event.target === event.currentTarget; }}
      onClick={event => {
        if (startedOutside.current && event.target === event.currentTarget && closeOnBackdrop && !busy) onClose?.();
        startedOutside.current = false;
      }}
    >
      <div className="global-modal__frame">
        <header className="global-modal__header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" aria-label="Close dialog" disabled={busy} onClick={() => onClose?.()}>×</button>
        </header>
        <div className="global-modal__body">{children}</div>
        {actions && <footer className="global-modal__footer">{actions}</footer>}
      </div>
    </dialog>,
    document.body
  );
}
