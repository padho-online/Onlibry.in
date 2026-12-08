import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const control = 'min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50';
const columns = [
  ['Time', 'w-[16%]'],
  ['Type', 'w-[10%]'],
  ['Page', 'w-[17%]'],
  ['Details', 'w-[23%]'],
  ['User ID', 'w-[21%]'],
  ['Name', 'w-[13%]'],
];
const cell = 'px-3 py-3 align-top [overflow-wrap:anywhere]';
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

export default function UserActivity() {
  const { user } = useAuth();
  const [kind,setKind] = useState('');
  const [uid,setUid] = useState('');
  const [items,setItems] = useState([]);
  const [before,setBefore] = useState(null);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');

  const load = useCallback(async (filters, cursor) => {
    setBusy(true);
    setError('');
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/indexx?engine=examenginex', {
        method:'POST', headers:{ Authorization:'Bearer '+token,'Content-Type':'application/json' },
        body:JSON.stringify({action:'activity',data:{...filters,before:cursor || undefined}})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load logs');
      setItems(previous => cursor ? [...previous,...result.items] : result.items);
      setBefore(result.before);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }, [user]);

  useEffect(() => { if (user) void load({kind:'',uid:''}); }, [load,user]);
  const [applied,setApplied] = useState({kind:'',uid:''});

  return (
    <section className="min-w-0 space-y-4">
      <h1 className="text-xl font-bold">User activity</h1>
      <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        const filters = {kind,uid:uid.trim()};
        setApplied(filters);
        setItems([]);
        setBefore(null);
        void load(filters);
      }}>
        <select aria-label="Activity type" value={kind} onChange={event => setKind(event.target.value)} className={control}>
          <option value="">All activity</option><option value="visit">Page visits</option><option value="search">Searches</option>
          <option value="save">Saved files</option><option value="unsave">Unsaved files</option>
          <option value="file_read">File reads</option><option value="result">Exam results</option>
        </select>
        <input aria-label="Firebase UID" placeholder="Filter by Firebase UID" value={uid} onChange={event => setUid(event.target.value)} className={control} />
        <button disabled={busy} className={control}>Apply filters</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div role="region" aria-label="User activity table" tabIndex={0}
        className="max-w-full overflow-x-auto rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-sky-600">
        <table className="w-full min-w-[54rem] table-fixed border-collapse text-left text-sm leading-5">
          <colgroup>{columns.map(([label, width]) => <col key={label} className={width} />)}</colgroup>
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
            <tr>{columns.map(([label]) => (
              <th key={label} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">{label}</th>
            ))}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {items.map(item => (
              <tr key={item.id} className="hover:bg-slate-50">
                <td className={cell + ' tabular-nums'}>
                  <time dateTime={new Date(item.createdAt).toISOString()} className="block whitespace-nowrap">
                    {dateFormat.format(item.createdAt)}
                    <span className="block text-xs text-slate-600">{timeFormat.format(item.createdAt)}</span>
                  </time>
                </td>
                <td className={cell + ' capitalize'}>{item.kind.replace('_',' ')}</td>
                <td className={cell}>{item.path}</td>
                <td className={cell}>
                  {item.detail}
                  {item.score && <p className="text-slate-600">{item.score.score} / {item.score.maxMarks} marks</p>}
                  {item.value != null && <p className="text-slate-600">{item.value} {item.kind === 'search' ? 'results' : 'seconds'}</p>}
                </td>
                <td className={cell + ' font-mono text-xs text-slate-600'}>{item.userId || '—'}</td>
                <td className={cell}>{item.guest ? 'Guest' : item.name || 'Unavailable'}</td>
              </tr>
            ))}
            {(busy || (!error && !items.length)) && (
              <tr><td colSpan={columns.length} className="px-3 py-4 text-slate-600">
                {busy ? <span role="status">Loading logs…</span> : 'No activity found.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
      {before && <button type="button" disabled={busy} className={control} onClick={() => void load(applied,before)}>Load more</button>}
    </section>
  );
}
