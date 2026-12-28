import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, usingMocks } from '../api.js';
import { useRequest } from '../useRequest.js';
import { useAlerts } from '../lib/alertsFeed.jsx';
import { motionOK, useCountUp } from '../motion.js';
import PageIntro from '../components/PageIntro.jsx';
import Formula from '../components/Formula.jsx';
import Portal from '../fx/Portal.jsx';
import { SourceNotice } from '../components/States.jsx';

const TYPES = [
  ['', 'Work it out from the file'],
  ['order', 'Orders or invoices'],
  ['enquiry', 'Enquiries or leads'],
  ['gst', 'GST records'],
  ['udyam', 'Udyam records'],
];
const STAGES = ['Reading the file', 'Cleaning names and numbers', 'Matching against every account', 'Checking for false merges'];
const OUTCOME = { matched: 'Joined', new: 'New customer', alert: 'Raised an alert' };
const COUNTERS = [
  ['records', 'Records'],
  ['accounts', 'Accounts'],
  ['alerts', 'Open alerts'],
];
const MAX_BYTES = 10 * 1024 * 1024;

// The importer's messages name its own settings; say the same thing in this screen's words.
function plain(error) {
  const text = error.detail || error.message;
  if (/company_name/.test(text)) return 'The file needs a column with the company name.';
  if (/record_type/.test(text)) return 'Choose what the rows are, then upload the file again.';
  return text;
}

function Counter({ label, before, after }) {
  const shown = useCountUp(after, 1400);
  const change = after - before;
  return (
    <div className={change ? 'moved' : ''}>
      <dt>{label}</dt>
      <dd>
        <span className="was">{before.toLocaleString('en-IN')}</span> <b>{Math.round(shown).toLocaleString('en-IN')}</b>
        {change !== 0 && (
          <em>
            {change > 0 ? '+' : '−'}
            {Math.abs(change)}
          </em>
        )}
      </dd>
    </div>
  );
}

export default function LiveUpload() {
  const samples = useRequest((o) => api.samples(o), 'samples');
  const { refresh } = useAlerts();
  const [type, setType] = useState('');
  const [over, setOver] = useState(false);
  const [stage, setStage] = useState(-1);
  const [out, setOut] = useState(null);
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const demo = usingMocks();
  const busy = stage >= 0;

  async function send(file, recordType) {
    setOut(null);
    setError(null);
    setNotice('');
    if (!/\.(csv|tsv|txt|xlsx|xml)$/i.test(file.name)) {
      setError({ message: 'Use a CSV, Excel (.xlsx) or Tally XML file.' });
      return;
    }
    if (file.size > MAX_BYTES) {
      setError({ message: 'The file is larger than 10 MB.' });
      return;
    }
    setStage(0);
    // The stages show what the backend is doing; the last one waits for the real answer.
    const timer = setInterval(() => setStage((s) => (s < 0 ? s : Math.min(STAGES.length - 1, s + 1))), motionOK() ? 520 : 50);
    try {
      const started = Date.now();
      const { data } = await api.uploadLive(file, recordType);
      const least = motionOK() ? 1900 : 0;
      await new Promise((done) => setTimeout(done, Math.max(0, least - (Date.now() - started))));
      setOut(data);
      refresh();
    } catch (problem) {
      setError(problem);
    } finally {
      clearInterval(timer);
      setStage(-1);
    }
  }

  async function sample(s) {
    try {
      const file = await api.sampleFile(s.file);
      setType(s.record_type);
      await send(file, s.record_type);
    } catch (problem) {
      setError(problem);
    }
  }

  async function reload() {
    setConfirming(false);
    setError(null);
    try {
      const { data } = await api.reloadDemo();
      setOut(null);
      setNotice(`The 600-row demo set is back: ${data.accounts} accounts, ${data.alerts} open alerts.`);
      refresh();
    } catch (problem) {
      setError(problem);
    }
  }

  return (
    <div className="lab">
      <PageIntro title="Live upload">
        Drop a sales file and watch each row get cleaned, matched to a customer, and checked for false merges.
      </PageIntro>
      <SourceNotice source={samples.source} reason={samples.reason} onRetry={samples.reload} />

      <div className="upload-grid">
        <div
          className={`dropzone ${over ? 'over' : ''} ${busy ? 'busy' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files[0] && !busy && !demo) send(e.dataTransfer.files[0], type);
          }}
        >
          <Portal power={busy ? 1 : over ? 0.7 : 0.15} />
          {busy ? (
            <ol className="upload-stages" role="status">
              {STAGES.map((s, i) => (
                <li key={s} className={i < stage ? 'done' : i === stage ? 'now' : ''}>
                  {s}
                </li>
              ))}
            </ol>
          ) : (
            <>
              <h2>Drop your file here</h2>
              <p className="muted">CSV, Excel or Tally XML, up to 10 MB</p>
              <label className={`btn ${demo ? 'is-off' : ''}`}>
                Choose a file
                <input
                  type="file"
                  className="sr-only"
                  accept=".csv,.tsv,.txt,.xlsx,.xml"
                  disabled={demo}
                  onChange={(e) => {
                    if (e.target.files[0]) send(e.target.files[0], type);
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="field">
                <span>What are the rows?</span>
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  {TYPES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
        <section>
          <h2>Or try a sample</h2>
          <ul className="samples">
            {(samples.data || []).map((s) => (
              <li key={s.file}>
                <button type="button" disabled={busy || demo || samples.source !== 'live'} onClick={() => sample(s)}>
                  <strong>{s.title}</strong>
                  <span>{s.note}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {demo && <p className="notice">Demo mode: uploading needs the backend.</p>}
      {error && (
        <p className="field-error" role="alert">
          {plain(error)} Nothing was imported. {error.kind === 'signIn' && <Link to="/signin?next=/how/upload">Sign in</Link>}
        </p>
      )}
      {notice && (
        <p className="result" role="status">
          {notice}
        </p>
      )}

      {out && (
        <section aria-live="polite">
          <h2 className="section-title">What {out.file_name} changed</h2>
          <dl className="counters">
            {COUNTERS.map(([key, label]) => (
              <Counter key={key} label={label} before={out.before[key]} after={out.after[key]} />
            ))}
          </dl>
          <p>
            {out.rows_added} rows cleaned. {out.rows_matched} joined a customer you already had
            {out.accounts_created > 0 &&
              `, and ${out.accounts_created} new ${out.accounts_created === 1 ? 'customer was' : 'customers were'} created`}
            .{out.rows_skipped > 0 && ` ${out.rows_skipped} rows were skipped.`}
          </p>
          {out.after.accounts - out.before.accounts < out.accounts_created && (
            <p className="muted">A row also joined two older accounts into one, so the account total rose by less.</p>
          )}
          {out.alerts_raised.length > 0 && (
            <div className="raised" role="alert">
              <div>
                <strong>
                  {out.alerts_raised.length} {out.alerts_raised.length === 1 ? 'alert' : 'alerts'} raised
                </strong>
                {out.alerts_raised.map((a) => (
                  <p key={a.id}>{a.reason}</p>
                ))}
              </div>
              <Link className="btn" to="/how/alerts">
                Decide now
              </Link>
            </div>
          )}
          <ul className="rows-out">
            {out.rows.map((r, i) => (
              <li key={r.record_id} className={`is-${r.outcome}`} style={{ '--i': Math.min(i, 24) }}>
                <span className="row-in">
                  <strong>{r.name}</strong>
                  <small>
                    {[r.clean_name && `read as “${r.clean_name}”`, r.pin && `PIN ${r.pin}`, r.product].filter(Boolean).join(', ')}
                  </small>
                </span>
                <span className="row-wire" aria-hidden="true" />
                <span className="row-to">
                  <b>{OUTCOME[r.outcome]}</b>
                  {r.account_id && <Link to={`/account/${r.account_id}`}>{r.account_name}</Link>}
                </span>
              </li>
            ))}
          </ul>
          {out.rows_hidden > 0 && <p className="muted small">And {out.rows_hidden} more rows.</p>}
          {out.skipped.length > 0 && (
            <details className="skipped">
              <summary>Skipped rows</summary>
              <ul>
                {out.skipped.map((s) => (
                  <li key={s.line}>
                    Line {s.line}: {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <Formula
        general="rows in the file = rows joined + rows that made a new customer + rows skipped"
        filled={
          out
            ? `${out.rows_in} = ${out.rows_matched} + ${out.rows_added - out.rows_matched} + ${out.rows_skipped}`
            : 'upload a file to fill this in'
        }
      >
        <p>A row is skipped only when it has no company name, or nothing to match on (no GSTIN, phone, email or PIN).</p>
      </Formula>

      {!demo && (
        <div className="reset-demo">
          {confirming ? (
            <div className="confirm">
              <p>
                <strong>Load the 600-row demo set?</strong> Every uploaded row, label, alert decision and erasure receipt in this database
                is removed.
              </p>
              <div className="actions">
                <button type="button" className="btn btn-danger" onClick={reload}>
                  Yes, load it
                </button>
                <button type="button" className="btn btn-plain" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-plain btn-small" disabled={busy} onClick={() => setConfirming(true)}>
              Start the demo again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
