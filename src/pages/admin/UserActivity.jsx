import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { adminApiFetch } from '../../services/adminApiClient.js';

const control = 'min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50';
const danger = control + ' border-red-300 text-red-700 hover:bg-red-50';
const columns = ['Time (IST)', 'Activity', 'Page', 'Details', 'User', 'Actions'];
const names = { visit: 'Page visit', search: 'Search', result: 'Exam result', file_read: 'PDF read', book_read: 'Book read', blog_view: 'Blog view (canonical)' };
const time = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const sessionTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata' });
const initial = { source: 'logger', kind: '', uid: '', auth: '', q: '', from: '', to: '' };

function sessionDuration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

function range(filters) {
  return {
    ...filters, uid: filters.uid.trim(), q: filters.q.trim(),
    from: filters.from ? Date.parse(filters.from + 'T00:00:00+05:30') : '',
    to: filters.to ? Date.parse(filters.to + 'T23:59:59.999+05:30') : ''
  };
}

function ActivityExclusions({ user, request }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!user) return;
    let active = true;
    setBusy(true);
    request('admin_activity_exclusions', { source: 'logger' }).then(result => {
      if (active) setItems(result.items);
    }).catch(failure => {
      if (active) setError(failure.message);
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [request, user]);

  async function changeExclusion(account, excluded) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      let uid = account?.uid;
      if (excluded) {
        const token = await user.getIdToken();
        const response = await adminApiFetch('/api/indexx?engine=users-admin', {
          method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'search', query: query.trim() })
        }, { module: 'User Activity' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Account lookup failed');
        uid = result.accounts?.[0]?.uid;
        if (!uid) throw new Error('No account matches that email or Firebase UID.');
      }
      const result = await request('admin_activity_exclusions', { source: 'logger' }, { uid, excluded });
      setItems(result.items);
      if (excluded) setQuery('');
      setStatus(excluded ? 'Account excluded from activity logging.' : 'Activity logging resumed for the account.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label="Excluded users" className="space-y-3 rounded-lg border border-slate-200 p-3">
    <h2 className="font-semibold">Excluded users</h2>
    <p className="text-sm text-slate-600">Pause activity logging for signed-in test and development accounts. Earlier logs stay in history.</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      if (query.trim()) void changeExclusion(null, true);
    }}>
      <label className="grid min-w-0 flex-1 gap-1 text-xs">Email or Firebase UID
        <input className={control} value={query} maxLength={320} onChange={event => setQuery(event.target.value)} />
      </label>
      <button type="submit" className={control} disabled={busy || !query.trim()}>Add excluded user</button>
    </form>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {status && <p role="status" className="text-sm text-green-800">{status}</p>}
    {items.length > 0 ? <ul className="divide-y divide-slate-200" aria-busy={busy}>
      {items.map(account => <li key={account.uid} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <div className="min-w-0 break-all">
          {(account.name || account.email) && <p>{account.name || account.email}</p>}
          <p className="font-mono text-xs text-slate-600">{account.uid}</p>
        </div>
        <button type="button" className={control} disabled={busy} aria-label={'Remove exclusion for ' + (account.email || account.uid)}
          onClick={() => void changeExclusion(account, false)}>Remove exclusion</button>
      </li>)}
    </ul> : !busy && !error && <p className="text-sm text-slate-600">No excluded users.</p>}
  </section>;
}

export default function UserActivity() {
  const { user } = useAuth();
  const [draft, setDraft] = useState(initial);
  const [applied, setApplied] = useState(initial);
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [snapshot, setSnapshot] = useState(0);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [phrase, setPhrase] = useState('');

  const request = useCallback(async (action, { source, ...query }, body) => {
    const token = await user.getIdToken();
    const legacy = source === 'legacy';
    const payload = legacy ? { action: 'legacyActivity', data: body ? { ...body, delete: true } : query } : body;
    const response = await adminApiFetch(legacy ? '/api/examenginex' : '/api/loggerx?' + new URLSearchParams({ action, ...query }), {
      method: payload ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(payload ? { body: JSON.stringify(payload) } : {})
    }, { module: 'User Activity' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Activity request failed');
    return result;
  }, [user]);

  const load = useCallback(async (filters, cursor) => {
    setBusy(true);
    setError('');
    try {
      const result = await request('admin_user_activity', { ...filters, ...cursor });
      setItems(prev => cursor ? [...prev, ...result.items] : result.items);
      setNext(result.next);
      setSnapshot(result.snapshot);
      if (!cursor) setTotal(result.total);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }, [request]);

  useEffect(() => { if (user) void load(initial); }, [load, user]);

  function apply(event) {
    event.preventDefault();
    const filters = range(draft);
    setApplied(filters);
    setConfirmation(null);
    setItems([]);
    setNext(null);
    setTotal(0);
    setMessage('');
    void load(filters);
  }

  async function erase() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const body = confirmation.id ? { id: confirmation.id } :
        { filters: applied, snapshot, confirm: phrase };
      const result = await request('admin_delete_user_activity', { source: applied.source }, body);
      setConfirmation(null);
      setItems([]);
      setNext(null);
      setMessage(result.deleted + (result.deleted === 1 ? ' activity log deleted.' : ' activity logs deleted.'));
      await load(applied);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const field = name => ({
    value: draft[name], onChange: event => {
      const value = event.target.value;
      setDraft(previous => ({ ...previous, [name]: value,
        ...(name === 'source' && value === 'legacy' && previous.kind === 'book_read' ? { kind: '' } : {}) }));
    }
  });
  const filtered = Object.entries(applied).some(([name, value]) => name !== 'source' && value !== '');

  return <section className="min-w-0 space-y-4">
    <h1 className="text-xl font-bold">User activities</h1>
    <ActivityExclusions key={user?.uid} user={user} request={request} />
    <form onSubmit={apply} className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-xs">Log source
        <select {...field('source')} className={control}>
          <option value="logger">LoggerX</option><option value="legacy">Earlier activity logs</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs">Activity type
        <select {...field('kind')} className={control}>
          <option value="">All tracked types</option>
          {Object.entries(names).filter(([key]) => draft.source !== 'legacy' || !['book_read', 'blog_view'].includes(key))
            .map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs">Account
        <select {...field('auth')} className={control}>
          <option value="">All accounts</option><option value="signed-in">Signed in</option><option value="guest">Guest</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs">Firebase UID<input {...field('uid')} maxLength={128} className={control}/></label>
      <label className="grid gap-1 text-xs">Search details<input {...field('q')} type="search" maxLength={120} className={control}/></label>
      <label className="grid gap-1 text-xs">From (IST)<input {...field('from')} type="date" className={control}/></label>
      <label className="grid gap-1 text-xs">Through (IST)<input {...field('to')} min={draft.from} type="date" className={control}/></label>
      <button disabled={busy} className={control}>Apply filters</button>
    </form>
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <p>{total.toLocaleString('en-IN')} matching logs</p>
      <button type="button" className={danger} disabled={busy || !filtered || !total}
        onClick={() => { setPhrase(''); setConfirmation({ count: total }); }}>Delete filtered logs</button>
    </div>
    {confirmation && <section className="space-y-2 rounded-lg border border-red-200 p-3" aria-label="Confirm permanent deletion">
      <p className="text-sm">
        {confirmation.id ? 'Permanently delete this activity log?' : 'Permanently delete the ' + confirmation.count + ' logs matching the applied filters?'}
      </p>
      {!confirmation.id && <label className="flex flex-wrap items-center gap-2 text-sm">Type DELETE to confirm
        <input autoFocus className={control} value={phrase} onChange={event => setPhrase(event.target.value)}/>
      </label>}
      <div className="flex gap-2">
        <button type="button" className={danger} disabled={busy || (!confirmation.id && phrase !== 'DELETE')} onClick={erase}>Delete permanently</button>
        <button type="button" className={control} disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
      </div>
    </section>}
    {message && <p role="status" className="text-sm text-green-800">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div role="region" aria-label="User activity table" tabIndex={0} className="max-w-full overflow-x-auto rounded-lg border border-slate-200">
      <table className="min-w-[53rem] w-full text-left text-sm">
        <thead className="bg-slate-50">
          <tr>{columns.map(name => <th key={name} scope="col" className="px-3 py-2">{name}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {items.map(item => <tr key={item.id} className="align-top hover:bg-slate-50">
            <td className="whitespace-nowrap px-3 py-2">
              {item.reading && <span className="block text-xs text-slate-600">Opened</span>}
              <time dateTime={new Date(item.reading?.openedAt ?? item.createdAt).toISOString()}>
                {item.reading ? sessionTime.format(item.reading.openedAt) : time.format(item.createdAt)}
              </time>
            </td>
            <td className="whitespace-nowrap px-3 py-2">{names[item.kind]}</td>
            <td className="px-3 py-2 break-all">{item.path}</td>
            <td className="px-3 py-2 break-words">
              {item.detail}
              {item.reading && <div className="mt-1 text-xs text-slate-700">
                {item.reading.mode === 'preview' && <p>PDF preview</p>}
                {item.reading.mode === 'offline' && <p>Offline book</p>}
                <p className="whitespace-nowrap">Closed {item.reading.closedAt === null ? '—' :
                  <time dateTime={new Date(item.reading.closedAt).toISOString()}>{sessionTime.format(item.reading.closedAt)}</time>}</p>
                <p className="tabular-nums">{item.reading.closedAt === null ? 'Recorded duration' : 'Duration'} {sessionDuration(item.reading.durationMs)}</p>
                {item.reading.closedAt === null && <p>Last update {sessionTime.format(item.reading.updatedAt)}</p>}
              </div>}
              {item.score && <p>{item.score.score}{item.score.maxMarks != null && ' / ' + item.score.maxMarks} marks</p>}
              {item.value != null && <p>{item.value} {item.kind === 'search' ? 'results' : 'seconds'}</p>}
            </td>
            <td className="px-3 py-2 break-all">{item.guest ? 'Guest' : <>{item.name || 'Signed in'}<p className="font-mono text-xs text-slate-600">{item.userId}</p></>}</td>
            <td className="px-3 py-2"><button type="button" disabled={busy} className={danger} onClick={() => setConfirmation(item)}>Delete</button></td>
          </tr>)}
          {(busy || (!error && !items.length)) && <tr><td colSpan={columns.length} className="p-3">
            <span role="status">{busy ? 'Loading logs…' : 'No matching activity.'}</span>
          </td></tr>}
        </tbody>
      </table>
    </div>
    {next && <button type="button" className={control} disabled={busy} onClick={() => void load(applied, { ...next, snapshot })}>Load more</button>}
  </section>;
}
