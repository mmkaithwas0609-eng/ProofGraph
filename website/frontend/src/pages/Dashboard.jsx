import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { useAlerts } from '../lib/alertsFeed.jsx';
import { useDataset } from '../lib/dataset.js';
import { useSession } from '../lib/useSession.js';
import { getRecents } from '../recents.js';
import { inr, pct, typeName } from '../format.js';
import { useCountUp } from '../motion.js';
import { colorOf } from '../components/SourceTag.jsx';
import NetworkScene from '../fx/NetworkScene.jsx';
import { Decode } from '../fx/Words.jsx';
import { ErrorState, Loading, SourceNotice } from '../components/States.jsx';

function Tile({ label, value, show, note, to, tone = '' }) {
  const n = useCountUp(value, 900);
  return (
    <Link to={to} className={`kpi ${tone}`}>
      <span className="kpi-label">{label}</span>
      <strong>{typeof value === 'number' ? show(n) : '—'}</strong>
      <span className="muted small">{note}</span>
    </Link>
  );
}

const whole = (n) => Math.round(n).toLocaleString('en-IN');

export default function Dashboard() {
  const session = useSession();
  const navigate = useNavigate();
  const { alerts, loaded, revision } = useAlerts();
  const version = `${revision}|${alerts.map((a) => a.id).join()}`; // new data, new numbers
  const metrics = useRequest((o) => api.metrics(o), `m${version}`, { keepPrevious: true });
  const city = useRequest((o) => api.segments('district', o), `d${version}`, { keepPrevious: true });
  const stage = useRequest((o) => api.segments('stage', o), `s${version}`, { keepPrevious: true });
  const pipeline = useRequest((o) => api.pipeline('', o), `p${version}`, { keepPrevious: true });
  const review = useRequest((o) => api.review(o), `r${version}`, { keepPrevious: true });
  const network = useRequest((o) => api.network(o), `n${version}`, { keepPrevious: true });
  const real = useDataset().used === 'real';
  const m = metrics.data;
  const totals = city.data?.totals;
  const size = real ? 'accounts' : 'lifetime_value_inr';
  const recents = getRecents();
  const types = Object.entries(pipeline.data?.by_type || {}).sort((a, b) => b[1] - a[1]);
  const all = types.reduce((n, [, c]) => n + c, 0);

  return (
    <div className="lab dash">
      <header className="intro">
        <div>
          <h1>
            <Decode>{session ? `Hello, ${session.user.name.split(' ')[0]}` : 'Dashboard'}</Decode>
          </h1>
          <p>Your customers, how sure we are about them, and what needs a decision.</p>
        </div>
        <div className="intro-actions">
          <Link className="btn" to="/search">
            Find a customer
          </Link>
        </div>
      </header>
      <SourceNotice source={metrics.source} reason={metrics.reason} onRetry={metrics.reload} />
      {metrics.error && <ErrorState error={metrics.error} onRetry={metrics.reload} what="the dashboard" />}
      {!m && !metrics.error && <Loading label="Loading the dashboard" rows={4} />}
      {m && (
        <div className="kpis">
          <Tile
            label="Customers and leads"
            value={totals?.accounts}
            show={whole}
            note={totals ? `from ${whole(totals.records)} records` : ''}
            to="/how/pipeline"
          />
          <Tile
            label="Bought so far"
            value={totals?.lifetime_value_inr}
            show={(n) => inr(Math.round(n))}
            note={real ? 'no order data in public sources' : 'synthetic order values'}
            to="/how/segments"
          />
          <Tile
            label="True matches found"
            value={m.proofgraph.match_rate}
            show={(n) => pct(n)}
            note={real ? 'on the synthetic test set' : 'target 95% or more'}
            to="/accuracy"
          />
          <Tile
            label="Wrong merges"
            value={m.proofgraph.false_merge_rate}
            show={(n) => pct(n, 2)}
            note={real ? 'on the synthetic test set' : `target 1% or less; key matching gets ${pct(m.naive.false_merge_rate, 0)}`}
            to="/accuracy"
            tone={m.proofgraph.false_merge_rate > 0.01 ? 'is-warn' : ''}
          />
        </div>
      )}

      {network.data && (
        <div className="stage-3d dash-stage">
          <NetworkScene
            data={network.data}
            calm
            onOpen={(id) => navigate(`/how/graph?account=${id}`)}
            label={`All ${network.data.accounts.length} accounts in 3D. The same picture, with controls, is on the Knowledge graph page.`}
          />
          <Link className="btn btn-plain btn-small dash-open" to="/how/graph?view=all">
            Open the knowledge graph
          </Link>
        </div>
      )}

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>Needs a decision</h2>
            <Link to="/how/alerts">All alerts</Link>
          </div>
          {!loaded && <Loading rows={2} label="Loading alerts" />}
          {loaded && alerts.length === 0 && <p className="muted">No suspected false merges.</p>}
          <ul className="todo">
            {alerts.slice(0, 3).map((a) => (
              <li key={a.id}>
                <Link to="/how/alerts">
                  <span className={`sev sev-${a.severity.toLowerCase()}`}>{a.severity}</span>
                  <span>
                    <strong>{a.account_name}</strong>
                    <span className="muted small">{a.title}</span>
                  </span>
                </Link>
              </li>
            ))}
            {review.data?.length > 0 && (
              <li>
                <Link to="/review">
                  <span className="sev sev-review">{review.data.length}</span>
                  <span>
                    <strong>Pairs to review</strong>
                    <span className="muted small">Same company, or two?</span>
                  </span>
                </Link>
              </li>
            )}
          </ul>
        </section>

        <section className="panel">
          <h2>Where the records come from</h2>
          <div className="mix" role="img" aria-label={types.map(([t, c]) => `${c} ${typeName(t, c)}`).join(', ')}>
            {types.map(([t, c]) => (
              <i key={t} style={{ flexGrow: c, background: colorOf(t) }} />
            ))}
          </div>
          <ul className="mix-legend">
            {types.map(([t, c]) => (
              <li key={t} style={{ '--c': colorOf(t) }}>
                {typeName(t, 2)} <b>{c}</b>
                <span className="muted small">{all ? pct(c / all, 0) : ''}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Top cities</h2>
            <Link to="/how/segments">All segments</Link>
          </div>
          <ol className="top-list">
            {(city.data?.segments || []).slice(0, 5).map((s) => (
              <li key={s.segment}>
                <Link to={`/territory?district=${encodeURIComponent(s.segment)}`}>
                  <span>{s.segment}</span>
                  <span className="seg-track">
                    <i style={{ width: `${(s[size] / Math.max(1, city.data.segments[0][size])) * 100}%` }} />
                  </span>
                  <b>{real ? whole(s.accounts) : inr(s.lifetime_value_inr)}</b>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel">
          <h2>Customer stage</h2>
          <ul className="stage-list">
            {(stage.data?.segments || []).map((s) => (
              <li key={s.segment}>
                <span>{s.segment}</span>
                <b>{s.accounts}</b>
              </li>
            ))}
          </ul>
        </section>

        {recents.length > 0 && (
          <section className="panel">
            <h2>Recently opened</h2>
            <ul className="stage-list">
              {recents.map((r) => (
                <li key={r.id}>
                  <Link to={`/account/${encodeURIComponent(r.id)}`}>{r.name}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
