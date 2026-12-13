import React, { useState } from 'react';
import { requestBooks } from './client';

export default function BookIssueReport({ user, book, unit, topic }) {
  const [state, setState] = useState('');
  const [error, setError] = useState('');
  async function send(event) {
    event.preventDefault();
    const message = new FormData(event.currentTarget).get('message');
    setState('busy');
    setError('');
    try {
      await requestBooks('report', { user, body: { slug: book.slug, version: book.version, unit: unit.id, topic: topic.id, message } });
      setState('sent');
    } catch (problem) {
      setError(problem.message);
      setState('');
    }
  }
  return <details>
    <summary>Report an issue in this topic</summary>
    {state === 'sent' ? <p role="status">Report sent.</p> :
      <form onSubmit={send} className="books-form">
        <label>What should be corrected?<textarea name="message" minLength={5} maxLength={1200} required /></label>
        <button type="submit" disabled={state === 'busy'}>{state === 'busy' ? 'Sending…' : 'Send report'}</button>
        {error && <p role="alert">{error}</p>}
      </form>}
  </details>;
}
