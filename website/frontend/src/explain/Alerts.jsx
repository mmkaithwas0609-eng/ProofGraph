import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAlerts } from '../lib/alertsFeed.jsx';
import { motionOK } from '../motion.js';
import { inr, pct } from '../format.js';
import PageIntro from '../components/PageIntro.jsx';
import Formula from '../components/Formula.jsx';
import SourceTag, { colorOf } from '../components/SourceTag.jsx';
import Radar from '../fx/Radar.jsx';
import Spark from '../fx/Spark.jsx';
import { Empty, Loading } from '../components/States.jsx';

const MODE = {
  live: 'Live. New alerts appear here at once.',
  polling: 'Checking every 3 seconds.',
  offline: 'The backend is not reachable. Showing saved alerts.',
  demo: 'Demo data. Split and Keep need the backend.',
  connecting: 'Connecting…',
};
const TRIGGERS = [
  ['Only a shared phone holds it together', 'Sister companies often answer one family number.', 'High'],
  ['Two very different names', 'A mobile number moved to a new owner.', 'High'],
  ['A rep said “different”, but it is still joined', 'Other records still link the two.', 'High'],
  ['An uploaded row joined two accounts', 'One row carried both companies’ details.', 'Medium or High'],
  ['The learned model disagrees with the rules', 'Rules say 0.90 or more, the model says under 0.50.', 'Medium'],
];

export function timeOf(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function AlertCard({ alert, onDone, disabled }) {
  const [busy, setBusy] = useState('');
  const [leaving, setLeaving] = useState('');
  const [error, setError] = useState(null);

  async function act(action) {
    setBusy(action);
    setError(null);
    try {
      const { data } = await api.resolveAlert(alert.id, action);
      if (motionOK()) {
        setLeaving(action);
        await new Promise((done) => setTimeout(done, 750));
      }
      onDone(alert, data);
    } catch (problem) {
      setError(problem);
      setBusy('');
    }
  }

  const [a, b] = alert.record_ids;
  return (
    <li className={`alert sev-${alert.severity.toLowerCase()} ${leaving ? `did-${leaving}` : ''}`}>
      <header>
        <span className={`sev sev-${alert.severity.toLowerCase()}`}>{alert.severity}</span>
        <h2>{alert.title}</h2>
        <time dateTime={alert.created_at}>{timeOf(alert.created_at)}</time>
      </header>
      <div className="pieces">
        {alert.groups.map((group, i) => (
          <div key={group[0].record_id} className="piece" style={{ '--c': colorOf(group[0].type), '--side': i % 2 ? 1 : -1 }}>
            {i > 0 && <Spark />}
            <strong>{group.find((r) => r.name)?.name || group[0].record_id}</strong>
            <span className="piece-recs">
              {group.slice(0, 4).map((r) => (
                <SourceTag key={r.record_id} type={r.type} />
              ))}
              {group.length > 4 && <span className="muted small">and {group.length - 4} more</span>}
            </span>
          </div>
        ))}
      </div>
      <p>{alert.reason}</p>
      <p className="muted small">
        Joined in <Link to={`/account/${alert.account_id}`}>{alert.account_name}</Link> at p = {alert.probability.toFixed(3)}.{' '}
        {alert.value_at_risk_inr > 0 && `${inr(alert.value_at_risk_inr)} of orders sit on this account. `}
        <Link to={`/how/scoring?a=${a}&b=${b}`}>See the score</Link>
      </p>
      <div className="actions">
        <button
          type="button"
          className={`btn ${alert.suggested_action === 'split' ? '' : 'btn-plain'}`}
          disabled={disabled || Boolean(busy)}
          onClick={() => act('split')}
        >
          {busy === 'split' ? 'Splitting…' : 'Split'}
        </button>
        <button
          type="button"
          className={`btn ${alert.suggested_action === 'keep' ? '' : 'btn-plain'}`}
          disabled={disabled || Boolean(busy)}
          onClick={() => act('keep')}
        >
          {busy === 'keep' ? 'Keeping…' : 'Keep together'}
        </button>
        <span className="muted small">Suggested: {alert.suggested_action}</span>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error.detail || error.message} Nothing was changed.{' '}
          {error.kind === 'signIn' && <Link to="/signin?next=/how/alerts">Sign in</Link>}
        </p>
      )}
    </li>
  );
}

export default function Alerts() {
  const { alerts, history, mode, loaded, refresh, dismiss } = useAlerts();
  const [result, setResult] = useState(null);
  useEffect(() => {
    dismiss();
    refresh();
  }, [dismiss, refresh]);

  const done = (alert, data) => {
    setResult({ alert, data });
    refresh();
  };

  return (
    <div className="lab">
      <PageIntro
        title="Alerts"
        actions={
          <Link className="btn btn-plain" to="/how/upload">
            Upload a file that raises one
          </Link>
        }
      >
        Accounts that may hold two different companies. The engine flags them, a person decides, and the decision teaches the learned model.
      </PageIntro>
      <div className={`radar-box ${alerts.length ? 'has-alerts' : ''}`}>
        <Radar alerts={alerts} live={mode === 'live' || mode === 'polling'} />
        <p className={`feed-mode is-${mode}`} role="status">
          {MODE[mode] || MODE.connecting}
        </p>
      </div>
      {result && (
        <div className="result" role="status">
          <p>
            <strong>
              {result.data.action === 'split'
                ? `Split. ${result.alert.account_name} is now ${result.data.account_ids.length} accounts.`
                : `Kept together. ${result.alert.account_name} stays one account.`}
            </strong>
          </p>
          <p>
            False-merge rate {pct(result.data.false_merge_rate_before, 2)} → {pct(result.data.false_merge_rate_after, 2)}.{' '}
            {result.data.action === 'split' && <Link to={`/account/${result.data.account_ids[0]}`}>Open the first account</Link>}
          </p>
        </div>
      )}
      {!loaded && <Loading label="Loading alerts" />}
      {loaded && alerts.length === 0 && (
        <Empty title="No suspected false merges">
          <p>Every account holds together on its own evidence.</p>
          <Link className="btn" to="/how/upload">
            Upload a file
          </Link>
        </Empty>
      )}
      <ul className="alerts" aria-label="Open alerts">
        {alerts.map((a) => (
          <AlertCard key={a.id} alert={a} onDone={done} disabled={mode === 'offline' || mode === 'demo'} />
        ))}
      </ul>

      {history.length > 0 && (
        <>
          <h2 className="section-title">Decided</h2>
          <ul className="decided">
            {history.map((h) => (
              <li key={h.id}>
                <b className={h.action}>{h.action === 'split' ? 'Split' : 'Kept'}</b>
                <span>{h.reason.split('. ')[0].replace(/\.$/, '')}.</span>
                <span className="muted small">
                  {timeOf(h.resolved_at)}
                  {h.resolved_by && ` by ${h.resolved_by}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="section-title">What raises an alert</h2>
      <ul className="trigger-table">
        {TRIGGERS.map(([name, why, severity]) => (
          <li key={name}>
            <strong>{name}</strong>
            <span className="muted">{why}</span>
            <span className={`sev sev-${severity.toLowerCase().startsWith('high') ? 'high' : 'medium'}`}>{severity}</span>
          </li>
        ))}
      </ul>
      <Formula
        general="take away the doubtful links. If the account falls into two or more pieces, raise one alert"
        filled={
          alerts[0]
            ? `${alerts[0].account_name}: without the doubtful link it is ${alerts[0].groups.length} pieces, so there is 1 alert`
            : 'no account falls apart right now, so there are 0 alerts'
        }
      >
        <p>Split labels the links between the pieces “different”. Keep labels them “same”. Both are saved and survive a restart.</p>
      </Formula>
    </div>
  );
}
