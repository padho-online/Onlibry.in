import { useEffect, useState } from 'react';
import { Bell, Check, MessageSquare, RefreshCw } from 'lucide-react';
import { adminFetchInbox, adminMarkInboxRead } from '../../services/subscriptionService';
import ExamNoticeMirrorPanel from '../../components/admin/ExamNoticeMirrorPanel';

const labels = {file:'PDF request', mock:'Mock test request', quiz:'Quiz request', feedback:'Feedback',explanation_review:'Explanation review',book_issue:'Book issue'};
const dateTime = new Intl.DateTimeFormat('en-IN', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});

export default function NoticeFeedback() {
  const [kind, setKind] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [before, setBefore] = useState(null);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    adminFetchInbox({kind,before,unread:unreadOnly ? 1 : 0}).then(data => {
      if (active) setResult(data);
    }).catch(failure => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, [kind,unreadOnly,before,version]);

  async function markRead(id) {
    setBusyId(id);
    setError('');
    try {
      await adminMarkInboxRead(id);
      setResult(previous => previous && {...previous,items:unreadOnly
        ? previous.items.filter(item => item.id !== id)
        : previous.items.map(item => item.id === id ? {...item,read_at:Date.now()} : item)});
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusyId(null);
    }
  }

  const control = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium';

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-950"><Bell size={20} /> Notice &amp; Feedback</h1>
          <p className="mt-1 text-sm text-slate-600">Access requests, explanation reviews and website feedback.</p>
        </div>
        <button type="button" className={control} onClick={() => setVersion(value => value + 1)}>
          <RefreshCw size={15} className="mr-1 inline" /> Refresh
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          Type
          <select className={control} value={kind} onChange={event => {setKind(event.target.value);setBefore(null);}}>
            <option value="all">All notices</option>
            <option value="requests">Access requests</option>
            <option value="feedback">Feedback</option>
            <option value="explanation_review">Explanation reviews</option>
            <option value="book_issue">Book issues</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={unreadOnly} onChange={event => {setUnreadOnly(event.target.checked);setBefore(null);}} />
          Unread only
        </label>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!result && !error && <p role="status" className="text-sm text-slate-600">Loading notices…</p>}
      {result?.items.length === 0 && <p className="rounded-lg border border-dashed p-4 text-sm text-slate-600">No notices here yet.</p>}

      <ExamNoticeMirrorPanel />

      {result?.items.map(item => (
        <article key={item.id} className={"rounded-xl border p-3 sm:p-4 " + (item.read_at ? 'border-slate-200' : 'border-emerald-200 bg-emerald-50')}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                <MessageSquare size={13} /> {labels[item.kind]} {!item.read_at && <span className="rounded-full bg-emerald-200 px-2 py-0.5">Unread</span>}
              </p>
              <h2 className="mt-1 break-words font-semibold text-slate-900">
                {item.kind === 'file'
                  ? <a className="hover:underline" href={'/viewer/' + encodeURIComponent(item.resource_id)}>{item.title}</a>
                  : item.title}
              </h2>
              <p className="mt-1 break-words text-xs text-slate-600">
                {item.requester_name || 'Reader'}{item.requester_email && ' · ' + item.requester_email} · {dateTime.format(new Date(item.created_at))}
              </p>
            </div>
            {!item.read_at && <button type="button" disabled={busyId !== null} onClick={() => markRead(item.id)} className={control}>
              <Check size={15} className="mr-1 inline" /> Mark as read
            </button>}
          </div>
          {item.kind==='explanation_review'&&<dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-slate-500">User name</dt><dd>{item.requester_name||'Reader'}</dd></div>
            <div><dt className="text-xs text-slate-500">User ID</dt><dd className="break-all">{item.user_id}</dd></div>
            <div><dt className="text-xs text-slate-500">Exam type</dt><dd>{item.review.examKind==='quiz'?'Quiz':'Mock test'}</dd></div>
            <div><dt className="text-xs text-slate-500">Exam name</dt><dd>{item.title}</dd></div>
            <div><dt className="text-xs text-slate-500">Exam ID</dt><dd className="break-all">{item.review.examId}</dd></div>
            <div><dt className="text-xs text-slate-500">Question number</dt><dd>{item.review.questionNumber}</dd></div>
          </dl>}
          {item.kind === 'feedback' && <>
            <p className="mt-3 text-xs font-medium capitalize text-slate-600">{item.feedback_type} · {item.user_type} · {item.rating}/5</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-900">{item.message}</p>
          </>}
          {item.kind === 'book_issue' && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-900">{item.message}</p>}
        </article>
      ))}

      {(before || result?.nextCursor) && (
        <div className="flex gap-2">
          {before && <button type="button" className={control} onClick={() => setBefore(null)}>Newest notices</button>}
          {result?.nextCursor && <button type="button" className={control} onClick={() => setBefore(result.nextCursor)}>Older notices</button>}
        </div>
      )}
    </section>
  );
}
