import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const control = 'rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50';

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
    <section className="space-y-4">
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
      {busy && <p role="status" className="text-sm">Loading logs…</p>}
      {!busy && !error && !items.length && <p className="text-sm text-slate-600">No activity found.</p>}
      {items.length > 0 && <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50"><tr>{['Time','Type','Page','Details','User ID','Name'].map(label => <th key={label} scope="col" className="p-3">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">{items.map(item => (
            <tr key={item.id}>
              <td className="whitespace-nowrap p-3">{new Date(item.createdAt).toLocaleString()}</td>
              <td className="p-3">{item.kind.replace('_',' ')}</td>
              <td className="p-3">{item.path}</td>
              <td className="p-3">{item.detail}{item.score && <p>{item.score.score} / {item.score.maxMarks} marks</p>}{item.value != null && <p>{item.value} {item.kind === 'search' ? 'results' : 'seconds'}</p>}</td>
              <td className="max-w-48 break-all p-3 text-xs text-slate-600">{item.userId || '—'}</td>
              <td className="min-w-32 break-words p-3">{item.guest ? 'Guest' : item.name || 'Unavailable'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      {before && <button type="button" disabled={busy} className={control} onClick={() => void load(applied,before)}>Load more</button>}
    </section>
  );
}
