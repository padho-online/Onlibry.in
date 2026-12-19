import { useId, useState } from 'react';
import { labelFor } from './studio-tools';

export function Field({ name, field, value, onChange }) {
  const id = useId();
  const label = labelFor(name);
  let input;
  if (field.type === 'select') input = <select id={id} value={value} onChange={event => onChange(event.target.value)}>
    {field.options.map(option => <option value={option} key={option}>{labelFor(option)}</option>)}
  </select>;
  else if (field.type === 'checkbox') input = <input id={id} type="checkbox" checked={Boolean(value)}
    onChange={event => onChange(event.target.checked)} />;
  else if (field.type === 'number') input = <input id={id} type="number" min={field.min} max={field.max} step="any"
    value={value} onChange={event => onChange(event.target.value === '' ? '' : Number(event.target.value))} />;
  else if (field.type === 'color') input = <span className="hs-color-field">
    <input aria-label={label + ' color picker'} type="color" value={/^#[\da-f]{6}/i.test(value) ? value.slice(0, 7) : '#000000'}
      onChange={event => onChange(event.target.value)} />
    <input id={id} value={value ?? ''} placeholder="#RRGGBB" maxLength={9} onChange={event => onChange(event.target.value)} />
  </span>;
  else if (field.multiline) input = <textarea id={id} value={value} maxLength={field.max} rows={3} onChange={event => onChange(event.target.value)} />;
  else input = <input id={id} type="text" inputMode={field.type === 'url' ? 'url' : undefined} value={value ?? ''}
    maxLength={field.max} onChange={event => onChange(event.target.value)}
    placeholder={field.instant ? '2027-01-01T09:00+05:30' : field.type === 'url' ? '/books or https://…' : undefined} />;
  return <label className={'hs-field' + (field.type === 'checkbox' ? ' hs-check' : '')} htmlFor={id}><span>{label}</span>{input}</label>;
}

export function Fields({ fields, data, onChange, omit = [] }) {
  return <div className="hs-fields">{Object.entries(fields).filter(([key]) => !omit.includes(key)).map(([key, field]) =>
    <Field key={key} name={key} field={field} value={data[key] ?? field.base} onChange={value => onChange(key, value)} />)}</div>;
}

export function Disclosure({ title, children, initial = false }) {
  const [open, setOpen] = useState(initial);
  return <details className="hs-disclosure" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>{open && children}
  </details>;
}
