import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { adminApiFetch } from '../../services/adminApiClient.js';

const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40';

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : '—';
}

export default function UsersManager() {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const request = useCallback(async (payload) => {
    const token = await user.getIdToken();
    const response = await adminApiFetch('/api/indexx?engine=users-admin', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, { module: 'Users' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Account request failed');
    return data;
  }, [user]);

  const load = useCallback(async (payload) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request(payload);
      const sortDesc = list => [...list].sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
      setAccounts(previous => sortDesc(payload.cursor ? [...previous, ...result.accounts] : result.accounts));
      if (!payload.cursor) setCurrentPage(1);
      setCursor(result.cursor || null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }, [request]);

  useEffect(() => {
    if (user) void load({ action: 'list' });
  }, [user, load]);

  async function applyAction() {
    const { account, action } = confirmation;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await request({ action, uid: account.uid, disabled: !account.disabled });
      setAccounts(previous => previous.map(row => row.uid === account.uid ? result.account : row));
      setNotice(action === 'revokeSessions' ? 'Refresh tokens revoked.' : result.account.disabled ? 'Account disabled.' : 'Account enabled.');
      setConfirmation(null);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(accounts.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedAccounts = accounts.slice(startIndex, startIndex + pageSize);

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Users</h1>
      <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        if (query.trim() && !busy) void load({ action: 'search', query });
      }}>
        <input aria-label="Email address or UID" placeholder="Exact email or UID" value={query}
          onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <button type="submit" className={button} disabled={busy || !query.trim()}>Search</button>
        <button type="button" className={button} disabled={busy} onClick={() => {
          setQuery('');
          void load({ action: 'list' });
        }}>All users</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}
      {confirmation && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>{confirmation.action === 'revokeSessions' ? 'Revoke sessions for' : confirmation.account.disabled ? 'Enable' : 'Disable'} {confirmation.account.email || confirmation.account.uid}?</p>
          <button type="button" className={button} disabled={busy} onClick={applyAction}>Confirm</button>
          <button type="button" className={button} disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-sm" aria-busy={busy}>
          <thead className="bg-slate-50 text-slate-700">
            <tr>{['Account', 'Status', 'Created', 'Last sign-in', 'Actions'].map(label => <th key={label} scope="col" className="p-3">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {paginatedAccounts.map(account => (
              <tr key={account.uid}>
                <td className="p-3">
                  {account.displayName && <p className="font-semibold">{account.displayName}</p>}
                  <p>{account.email || 'No email'}</p>
                  <p className="text-xs text-slate-600">{account.uid}</p>
                </td>
                <td className="p-3">
                  <p>{account.disabled ? 'Disabled' : 'Active'}</p>
                  {account.email && <p className="text-xs text-slate-600">{account.emailVerified ? 'Email verified' : 'Email unverified'}</p>}
                </td>
                <td className="whitespace-nowrap p-3">{formatDate(account.createdAt)}</td>
                <td className="whitespace-nowrap p-3">{formatDate(account.lastSignInAt)}</td>
                <td className="p-3">
                  {account.protected ? <span className="text-slate-600">Protected admin</span> : (
                    <div className="flex gap-2 whitespace-nowrap">
                      <button type="button" className={button} disabled={busy || !!confirmation} onClick={() => setConfirmation({ account, action: 'setDisabled' })}>{account.disabled ? 'Enable' : 'Disable'}</button>
                      <button type="button" className={button} disabled={busy || !!confirmation} onClick={() => setConfirmation({ account, action: 'revokeSessions' })}>Revoke sessions</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {busy && <p role="status" className="p-3 text-sm text-slate-600">Loading…</p>}
        {!busy && !error && !accounts.length && <p className="p-3 text-sm text-slate-600">No accounts found.</p>}
      </div>
      {accounts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <div className="flex items-center gap-2">
            <span>
              Showing {startIndex + 1}–{Math.min(startIndex + pageSize, accounts.length)} of {accounts.length}
            </span>
            <select
              aria-label="Users per page"
              value={pageSize}
              onChange={event => {
                setPageSize(Number(event.target.value));
                setCurrentPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              {[25, 50, 100].map(size => (
                <option key={size} value={size}>{size} / page</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={button} disabled={safePage <= 1} onClick={() => setCurrentPage(1)}>First</button>
            <button type="button" className={button} disabled={safePage <= 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))}>Prev</button>
            <span className="px-2 text-xs font-medium">Page {safePage} of {totalPages}</span>
            <button type="button" className={button} disabled={safePage >= totalPages} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}>Next</button>
            <button type="button" className={button} disabled={safePage >= totalPages} onClick={() => setCurrentPage(totalPages)}>Last</button>
          </div>
        </div>
      )}
      {cursor && <button type="button" className={button} disabled={busy} onClick={() => void load({ action: 'list', cursor })}>Load more</button>}
    </section>
  );
}
