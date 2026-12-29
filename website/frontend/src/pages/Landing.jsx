import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { useSession } from '../lib/useSession.js';
import { decide, logistic, signed } from '../lib/scoring.js';
import { pct } from '../format.js';
import { useCountUp } from '../motion.js';
import Ticker from '../fx/Ticker.jsx';
import BrandMark from '../fx/BrandMark.jsx';
import MotionSwitch from '../fx/MotionSwitch.jsx';
import { Words } from '../fx/Words.jsx';
import Threads from '../components/Threads.jsx';
import Reveal from '../components/Reveal.jsx';
import LogisticCurve from '../components/LogisticCurve.jsx';
import { SOURCE_COLOR } from '../components/SourceTag.jsx';
import { COMPARE, FEATURES, FLOW, MARKET, NAV, PROBLEMS, PEOPLE, TEAM } from './landingContent.js';

const TRY = [
  ['phone', 'Same phone', 6, 1],
  ['name', 'Almost the same name', 5, 1],
  ['domain', 'Same company email', 5, 1],
  ['gstin', 'Same GSTIN', 9, 1],
  ['ip', 'Same office IP address', 2, 0],
  ['pan', 'Different PAN', -12, 0],
];
const SAYS = {
  merge: 'Merge. One customer.',
  review: 'Not sure. Ask a rep.',
  separate: 'Keep them apart.',
  blocked: 'Blocked. Two legal companies.',
};

function TryIt() {
  const [on, setOn] = useState(() => new Set(['phone']));
  const flip = (key) => {
    const next = new Set(on);
    if (!next.delete(key)) next.add(key);
    setOn(next);
  };
  const live = TRY.filter(([key]) => on.has(key));
  const z = live.reduce((sum, [, , w]) => sum + w, -6);
  const points = live.reduce((sum, [, , , n]) => sum + n, 0);
  const p = logistic(z);
  const verdict = decide(p, points, on.has('pan'));
  return (
    <div className="try">
      <div>
        <p className="try-label">Two records share:</p>
        <div className="try-clues">
          {TRY.map(([key, label, w, n]) => (
            <button key={key} type="button" aria-pressed={on.has(key)} className={w < 0 ? 'neg' : ''} onClick={() => flip(key)}>
              <span>{label}</span>
              <b>{signed(w)}</b>
              <small>{n === 1 ? '1 point' : `${n} points`}</small>
            </button>
          ))}
        </div>
        <p className={`try-says is-${verdict}`} role="status">
          {SAYS[verdict]}
          <small>
            Probability {p > 0.9995 ? 'over 0.999' : p.toFixed(3)}, {points} {points === 1 ? 'point' : 'points'}. Merging needs 0.90 and 2.
          </small>
        </p>
      </div>
      <LogisticCurve z={z} label={`p = ${p > 0.9995 ? '>0.999' : p.toFixed(3)}`} />
    </div>
  );
}

function Stat({ value, show, label, tone }) {
  const n = useCountUp(value, 1300);
  return (
    <div className={tone}>
      <dd>{typeof value === 'number' ? show(n) : '—'}</dd>
      <dt>{label}</dt>
    </div>
  );
}

// The hero plays through a few well-documented accounts. The first is there at once; the others follow.
function useExamples(first, network) {
  const [more, setMore] = useState([]);
  const start = first.data?.example;
  const live = first.source === 'live' && network.source === 'live';
  useEffect(() => {
    if (!live || !start) return undefined;
    const controller = new AbortController();
    const rich = network.data.accounts
      .filter((a) => a.account_id !== start.account_id && !a.alert && a.types.length >= 7 && a.types.length <= 9)
      .sort((a, b) => new Set(b.types).size - new Set(a.types).size || b.value_inr - a.value_inr)
      .slice(0, 4);
    Promise.all(rich.map((a) => api.pipeline(a.account_id, { signal: controller.signal }))).then(
      (all) => setMore(all.map((r) => r.data.example)),
      () => {},
    );
    return () => controller.abort();
  }, [live, start, network.data]);
  return useMemo(() => (start ? [start, ...more] : []), [start, more]);
}

export default function Landing() {
  const { search, hash } = useLocation();
  const session = useSession();
  const example = useRequest((o) => api.pipeline('', o), 'landing');
  const metrics = useRequest((o) => api.metrics(o), 'metrics');
  const network = useRequest((o) => api.network(o), 'network');
  const examples = useExamples(example, network);
  const [menu, setMenu] = useState(false);
  const loaded = Boolean(example.data);

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash, loaded]);

  // Old links looked like /?q=name, and the phone app opens at "/": both belong on Search.
  if (new URLSearchParams(search).has('q')) return <Navigate to={`/search${search}`} replace />;
  if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()) return <Navigate to="/search" replace />;

  const m = metrics.data;
  const measured = metrics.source === 'live';
  return (
    <div className="landing">
      <header className="land-top">
        <a href="#overview" className="brand">
          <BrandMark />
          ProofGraph
        </a>
        <nav id="land-nav" aria-label="Page sections" className={menu ? 'is-open' : ''}>
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={() => setMenu(false)}>
              {label}
            </a>
          ))}
          <Link to="/simulator">Simulator</Link>
        </nav>
        <div className="land-actions">
          <Link className="quiet" to={session ? '/dashboard' : '/signin'}>
            {session ? session.user.name.split(' ')[0] : 'Sign in'}
          </Link>
          <Link className="btn btn-small" to="/dashboard">
            Open the app
          </Link>
          <button type="button" className="menu-btn" aria-expanded={menu} aria-controls="land-nav" onClick={() => setMenu(!menu)}>
            Menu
          </button>
        </div>
      </header>

      <main id="overview">
        <section className="land-hero">
          <div className="hero-copy">
            <h1>
              <Words>Every customer fact, with its proof.</Words>
            </h1>
            <p>
              One buyer reaches you by phone, WhatsApp, IndiaMART and a tender, and looks like five strangers. ProofGraph joins the records
              into one customer and shows the source, age and confidence of every fact.
            </p>
            <div className="actions">
              <Link className="btn btn-big" to="/how/pipeline">
                See how it works
              </Link>
              <Link className="btn btn-plain btn-big" to="/search">
                Search a customer
              </Link>
            </div>
          </div>
          {examples.length > 0 && <Threads examples={examples} />}
          {!examples.length && <div className="threads is-empty" aria-hidden="true" />}
        </section>

        {network.data && <Ticker accounts={network.data.accounts.filter((a) => a.types.length > 3)} />}

        {m && (
          <section className="land-stats" aria-label="Measured results">
            <dl>
              <Stat value={m.proofgraph.match_rate} show={(v) => pct(v)} label="of true matches found" />
              <Stat value={m.proofgraph.false_merge_rate} show={(v) => pct(v, 2)} label="of merges are wrong" />
              <Stat value={m.naive.false_merge_rate} show={(v) => pct(v)} label="wrong with simple key matching" tone="is-bad" />
              <Stat value={m.identity_records} show={(v) => Math.round(v).toLocaleString('en-IN')} label="identity records scored" />
            </dl>
            <p className="muted small">
              {measured
                ? 'Measured on synthetic test data, against its answer key. Not field results.'
                : 'Saved example numbers. Start the backend to measure them live.'}
            </p>
          </section>
        )}

        <section id="problem" className="land-section">
          <Reveal>
            <h2>
              <Words>One customer looks like many strangers</Words>
            </h2>
            <p className="lead">
              A distributor on SP Road or Lamington Road sells through six channels, and no ID runs through all of them. Matching on a
              shared phone or address joins the wrong companies instead.
            </p>
          </Reveal>
          <div className="problem-grid">
            {PROBLEMS.map(([title, text], i) => (
              <Reveal key={title} delay={i * 70} className="problem">
                <h3>{title}</h3>
                <p>{text}</p>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="solution" className="land-section">
          <Reveal>
            <h2>
              <Words>AI proposes. Evidence decides.</Words>
            </h2>
            <p className="lead">
              Each clue two records share adds to a score. They join only with a probability of 0.90 and two independent points, and never
              when their PANs differ. Try it.
            </p>
          </Reveal>
          <Reveal>
            <TryIt />
          </Reveal>
          <ol className="land-flow">
            {FLOW.map(([name, text, to], i) => (
              <Reveal as="li" key={name} delay={i * 90}>
                <Link to={to}>
                  <h3>{name}</h3>
                  <p>{text}</p>
                </Link>
              </Reveal>
            ))}
          </ol>
        </section>

        <section className="land-section">
          <Reveal>
            <h2>
              <Words>One graph, four people asking</Words>
            </h2>
          </Reveal>
          <div className="people">
            {PEOPLE.map(([who, question, answer, to, link], i) => (
              <Reveal key={who} delay={i * 80} className="person">
                <p className="who">{who}</p>
                <h3>“{question}”</h3>
                <p>{answer}</p>
                <Link to={to}>{link}</Link>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="features" className="land-section">
          <Reveal>
            <h2>
              <Words>What works today, and what comes next</Words>
            </h2>
            <p className="lead">Everything marked Working runs on this site now. We mark the rest honestly.</p>
          </Reveal>
          {FEATURES.map(([group, items]) => (
            <Reveal key={group} className="feature-group">
              <h3>{group}</h3>
              <ul>
                {items.map(([name, text, to]) => (
                  <li key={name} className={to ? '' : 'is-next'}>
                    {to ? <Link to={to}>{name}</Link> : <span className="f-name">{name}</span>}
                    <p>{text}</p>
                    <span className="f-state">{to ? 'Working' : 'Next'}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </section>

        <section id="architecture" className="land-section">
          <Reveal>
            <h2>
              <Words>Runs on one laptop, with no paid keys</Words>
            </h2>
            <p className="lead">
              Customer lists stay on the seller’s own machine. The rules and the checks decide what is shown; models only help to find and
              phrase it.
            </p>
          </Reveal>
          <Reveal className="arch">
            <div className="arch-col sources">
              <h3>Records in</h3>
              <ul>
                {[
                  ['order', 'Tally and Excel orders'],
                  ['enquiry', 'IndiaMART and Gmail enquiries'],
                  ['gst', 'GST records'],
                  ['udyam', 'Udyam records'],
                  ['session', 'Web sessions'],
                  ['tender', 'GeM tenders'],
                  ['job', 'Job posts'],
                ].map(([type, label]) => (
                  <li key={type} style={{ '--c': SOURCE_COLOR[type] }}>
                    {label}
                  </li>
                ))}
              </ul>
            </div>
            <div className="arch-col decide">
              <h3>Clean and match</h3>
              <p>Name, GSTIN and PIN cleaning. Match score with a PAN block.</p>
            </div>
            <div className="arch-col">
              <h3>Claims and graph</h3>
              <p>Source, date and confidence for each fact, fading with age.</p>
            </div>
            <div className="arch-col decide">
              <h3>False-merge check</h3>
              <p>After every upload and label. A person splits or keeps.</p>
            </div>
            <div className="arch-col">
              <h3>Website and app</h3>
              <p>FastAPI and SQLite behind React. PostgreSQL when hosted.</p>
            </div>
          </Reveal>
        </section>

        <section id="market" className="land-section">
          <Reveal>
            <h2>
              <Words>Built for sellers with 5 to 50 reps</Words>
            </h2>
            <p className="lead">
              We start with one robotics and drone parts seller, then parts distributors, then pharma, FMCG and building materials.
            </p>
          </Reveal>
          <dl className="market">
            {MARKET.map(([figure, label, src]) => (
              <Reveal key={label}>
                <dd>{figure}</dd>
                <dt>
                  {label}
                  <small>{src}</small>
                </dt>
              </Reveal>
            ))}
          </dl>
          <Reveal className="table-wrap">
            <table className="compare">
              <thead>
                <tr>
                  <th scope="col">What a rep needs</th>
                  {COMPARE.columns.map((c, i) => (
                    <th key={c} scope="col" className={i === 0 ? 'us' : ''}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARE.rows.map(([need, ...cells]) => (
                  <tr key={need}>
                    <th scope="row">{need}</th>
                    {cells.map((c, i) => (
                      <td key={COMPARE.columns[i]} className={`${i === 0 ? 'us' : ''} is-${c.toLowerCase()}`}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Reveal>
          <p className="muted small">Ratings come from public product pages, not hands-on tests.</p>
        </section>

        <section id="team" className="land-section">
          <Reveal>
            <h2>
              <Words>Team MARSZ</Words>
            </h2>
          </Reveal>
          <ul className="team">
            {TEAM.map(([name, role], i) => (
              <Reveal as="li" key={name} delay={i * 70}>
                <span aria-hidden="true">
                  {name
                    .split(' ')
                    .map((w) => w[0])
                    .join('')}
                </span>
                <strong>{name}</strong>
                <p className="muted">{role}</p>
              </Reveal>
            ))}
          </ul>
        </section>

        <section className="land-end">
          <span className="end-rings" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <h2>Break it yourself</h2>
          <p>Add noise, switch the guard off, publish a tender. The same engine answers in front of you.</p>
          <Link className="btn btn-big" to="/simulator">
            Open the simulator
          </Link>
        </section>
      </main>
      <footer className="land-foot">
        <MotionSwitch />
        <p>ProofGraph by Team MARSZ. CodeRed ’26, Startup track, Think Robotics PS 01.</p>
        <p>
          Real records come from the Udyam register (data.gov.in) and GeM. Test data is synthetic, and every page says which one it shows.{' '}
          <a href="https://github.com/mmkaithwas0609-eng/ProofGraph">Source code</a>
        </p>
      </footer>
    </div>
  );
}
