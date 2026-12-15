import React, { createContext, useContext, useEffect, useState } from 'react';

const key = 'onlibry-books-reader';
const mobileReader = '(max-width: 767px)';
const controls = {
  flow: { label: 'Reading mode', options: { continuous: 'Continuous scrolling', read: 'Topic by topic' } },
  theme: { label: 'Theme', options: { system: 'System', light: 'Light', dark: 'Dark', sepia: 'Sepia' } },
  font: { label: 'Text size', options: { auto: 'Device default', smaller: 'Smaller', small: 'Small', standard: 'Standard', large: 'Large', larger: 'Extra large' } },
  family: { label: 'Typography', options: { comic: 'Comic Sans MS', serif: 'Book serif', sans: 'Sans serif' } },
  width: { label: 'Reading width', options: { standard: 'Standard', narrow: 'Narrow', wide: 'Wide', full: 'Full width' } },
  spacing: { label: 'Line spacing', options: { standard: 'Standard', compact: 'Compact', loose: 'Loose' } },
  alignment: { label: 'Text alignment', options: { left: 'Left align', justify: 'Justify' } },
  paragraphs: { label: 'Paragraph space', options: { standard: 'Standard', loose: 'Extra space' } },
  answers: { label: 'Answers in Read mode', options: { show: 'Visible', hide: 'Collapsed' } },
};
const defaults = { flow: 'continuous', theme: 'sepia', family: 'sans', width: 'standard', spacing: 'compact', alignment: 'justify', paragraphs: 'standard', answers: 'show' };
const preferences = createContext(null);
export const useReaderPreferences = () => useContext(preferences)?.value;
function read() {
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    return Object.fromEntries(Object.entries(controls).flatMap(([field, { options }]) =>
      Object.hasOwn(options, stored?.[field]) ? [[field, stored[field]]] : []));
  } catch { return {}; }
}

export function ReaderAppearance() {
  const context = useContext(preferences);
  if (!context) return null;
  const { value, update, reset } = context;
  return (
    <details className="books-settings">
      <summary title="Appearance">Aa<span className="books-sr-only"> Reader settings</span></summary>
      <div className="books-actions">
        {Object.entries(controls).map(([field, { label, options }]) => <label key={field}>{label}{' '}
          <select value={value[field]} onChange={event => update(field, event.target.value)}>
            {Object.entries(options).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>)}
        <button type="button" onClick={reset}>Reset appearance</button>
      </div>
    </details>
  );
}

export default function ReaderSettings({ children, defaultsForBook, dedicated }) {
  const [overrides, setOverrides] = useState(read);
  const [mobile, setMobile] = useState(() => window.matchMedia(mobileReader).matches);
  useEffect(() => {
    const viewport = window.matchMedia(mobileReader);
    const update = () => setMobile(viewport.matches);
    update();
    viewport.addEventListener('change', update);
    return () => viewport.removeEventListener('change', update);
  }, []);
  const value = {
    ...defaults, ...defaultsForBook, theme: 'sepia', font: mobile ? 'smaller' : 'auto', family: defaults.family,
    spacing: 'compact', ...overrides, updateFlow: flow => setOverrides(current => ({ ...current, flow })),
  };
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(overrides)); } catch { /* Settings still apply to the current page. */ }
  }, [overrides]);
  return <preferences.Provider value={{ value, update: (field, option) => setOverrides(current => ({ ...current, [field]: option })),
    reset: () => setOverrides({}) }}>
    <div className="books-preferences" data-theme={value.theme} data-font={value.font} data-width={value.width}
      data-spacing={value.spacing} data-family={value.family} data-paragraphs={value.paragraphs} data-alignment={value.alignment}>
    {!dedicated && <ReaderAppearance />}
    {children}
    </div>
  </preferences.Provider>;
}
