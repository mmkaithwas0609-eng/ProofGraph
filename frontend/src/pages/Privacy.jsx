import { useState } from 'react';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { typeName } from '../format.js';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

function Receipt({ receipt, demo }) {
  const when = new Date(receipt.time);
  return (
    <section className="receipt" role="status" aria-label="Erasure receipt">
      <span className="seal" aria-hidden="true">
        Erased
      </span>
      <h2>Personal data erased</h2>
      {demo && <p className="muted small">Demo receipt. No stored data was changed.</p>}
      <dl>
        <div>
          <dt>Receipt</dt>
          <dd>
            <code>{receipt.receipt_id}</code>
          </dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{Number.isNaN(when.getTime()) ? receipt.time || '—' : when.toLocaleString('en-IN')}</dd>
        </div>
        <div>
          <dt>Person key</dt>
          <dd>
            <code>{receipt.person_key}</code>
          </dd>
        </div>
        <div>
          <dt>Records changed</dt>
          <dd>{receipt.records_changed ?? '—'}</dd>
        </div>
        <div>
          <dt>Fields erased</dt>
          <dd>{receipt.fields_erased.join(', ') || '—'}</dd>
        </div>
        <div>
          <dt>Kept</dt>
          <dd>{receipt.kept || '—'}</dd>
        </div>
      </dl>
      <button type="button" className="btn btn-plain no-print" onClick={() => window.print()}>
        Print receipt
      </button>
    </section>
  );
}

export default function Privacy() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [failure, setFailure] = useState('');
  const people = useRequest((o) => api.findPerson(q, o), q || null);

  function submit(event) {
    event.preventDefault();
    const value = text.trim();
    setDone(null);
    setConfirming('');
    setFailure(value.length < 3 ? 'Enter at least 3 characters.' : '');
    if (value.length < 3) return;
    if (value === q) people.reload();
    else setQ(value);
  }

  async function erase(key) {
    setBusy(true);
    setFailure('');
    try {
      const reply = await api.erasePerson(key);
      setDone({ receipt: reply.data, demo: reply.source === 'demo' });
      setConfirming('');
      setText('');
      setQ('');
    } catch (error) {
      // After a timeout we cannot know whether the backend finished, so say exactly that.
      setFailure(`${error.message} The erasure was not confirmed. Search again to check.`);
    } finally {
      setBusy(false);
    }
  }

  const locked = people.source === 'fallback';
  return (
    <div>
      <h1>Privacy</h1>
      <p className="muted">Find a person’s data and erase it when they ask (DPDP Act).</p>
      <div className="privacy-grid">
        <div className="privacy-main">
          <form className="searchbox no-print" role="search" onSubmit={submit}>
            <label htmlFor="person" className="sr-only">
              Person’s name, email or phone
            </label>
            <input
              id="person"
              type="search"
              value={text}
              maxLength={120}
              placeholder="Name, email or phone"
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" className="btn">
              Find
            </button>
          </form>
          {failure && (
            <p className="field-error" role="alert">
              {failure}
            </p>
          )}
          {done && <Receipt receipt={done.receipt} demo={done.demo} />}
          <SourceNotice source={people.source} reason={people.reason} onRetry={people.reload} />
          {q && people.loading && <Loading label="Looking" />}
          {people.error && <ErrorState error={people.error} onRetry={people.reload} what="that person" />}
          {people.data && people.data.length === 0 && (
            <Empty title="No person matches">
              <p>We hold no personal data matching “{q}”.</p>
            </Empty>
          )}
          <ul className="cards">
            {(people.data || []).map((p) => (
              <li key={p.person_key} className="card">
                <h2>{p.name}</h2>
                <p className="muted small">
                  {p.records.length} {p.records.length === 1 ? 'record' : 'records'} hold personal data
                </p>
                <ul className="records">
                  {p.records.map((r) => (
                    <li key={r.record_id}>
                      <p>
                        <code>{r.record_id}</code> {typeName(r.type)}: {r.fields.join(', ')}
                      </p>
                      <p className="muted small">Held for: {r.purpose || 'not stated'}</p>
                    </li>
                  ))}
                </ul>
                {confirming === p.person_key ? (
                  <div className="confirm">
                    <p>
                      <strong>Erase this person’s data for good?</strong> This cannot be undone.
                    </p>
                    <div className="actions">
                      <button type="button" className="btn btn-danger" disabled={busy} onClick={() => erase(p.person_key)}>
                        {busy ? 'Erasing…' : 'Yes, erase'}
                      </button>
                      <button type="button" className="btn btn-plain" disabled={busy} onClick={() => setConfirming('')}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn btn-plain" disabled={locked} onClick={() => setConfirming(p.person_key)}>
                    Erase personal data
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
        <aside className="explain no-print" aria-label="What erasing does">
          <h2>What gets erased</h2>
          <ul className="gone">
            <li>Name</li>
            <li>Email</li>
            <li>Phone</li>
            <li>IP address</li>
          </ul>
          <h2>What stays</h2>
          <ul className="stays">
            <li>GSTIN</li>
            <li>PAN</li>
            <li>Company name</li>
          </ul>
          <p>Business identifiers are not personal data. Every erasure returns a receipt.</p>
        </aside>
      </div>
    </div>
  );
}
