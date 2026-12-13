import React, { useEffect, useState } from 'react';

const key = 'onlibry-books-reader';
const controls = {
  theme: { label: 'Theme', options: { system: 'System', light: 'Light', dark: 'Dark', sepia: 'Sepia' } },
  font: { label: 'Text size', options: { standard: 'Standard', large: 'Large', larger: 'Extra large' } },
  width: { label: 'Reading width', options: { standard: 'Standard', narrow: 'Narrow', wide: 'Wide', full: 'Full width' } },
  spacing: { label: 'Line spacing', options: { standard: 'Standard', compact: 'Compact', loose: 'Loose' } },
};
const defaults = { theme: 'system', font: 'standard', width: 'standard', spacing: 'standard' };
function read() {
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    return Object.fromEntries(Object.entries(controls).flatMap(([field, { options }]) =>
      Object.hasOwn(options, stored?.[field]) ? [[field, stored[field]]] : []));
  } catch { return {}; }
}

export default function ReaderSettings({ children, defaultsForBook }) {
  const [overrides, setOverrides] = useState(read);
  const value = { ...defaults, ...defaultsForBook, ...overrides };
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(overrides)); } catch { /* Settings still apply to the current page. */ }
  }, [overrides]);
  return <div className="books-preferences" data-theme={value.theme} data-font={value.font} data-width={value.width} data-spacing={value.spacing}>
    <details className="books-settings">
      <summary>Reader settings</summary>
      <div className="books-actions">
        {Object.entries(controls).map(([field, { label, options }]) => <label key={field}>{label}{' '}
          <select value={value[field]} onChange={event => setOverrides({ ...overrides, [field]: event.target.value })}>
            {Object.entries(options).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>)}
      </div>
    </details>
    {children}
  </div>;
}
