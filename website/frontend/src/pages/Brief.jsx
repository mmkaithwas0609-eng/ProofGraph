import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { addRecent, getRecents } from '../recents.js';
import { ago, inr } from '../format.js';
import { useCountUp } from '../motion.js';
import ClaimRow from '../components/ClaimRow.jsx';
import Ring from '../components/Ring.jsx';
import PitchCard from '../components/PitchCard.jsx';
import VoiceBrief from '../components/VoiceBrief.jsx';
import RecordStrip from '../components/RecordStrip.jsx';
import StateBadge from '../components/StateBadge.jsx';
import { Empty, ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const AHEAD = [
  [0, 'Today'],
  [30, '+30 days'],
  [90, '+90 days'],
  [365, '+1 year'],
];

const GROUPS = [
  ['Identity', /gstin|pan|name|pin|address|udyam|district|state|employee|turnover|industry/i],
  ['Purchases', /bought|purchase|order|owns/i],
  ['Interest and signals', /brows|view|cart|session|tender|hiring|job|enquir/i],
  ['Contacts', /contact|person|phone|email/i],
];

export function groupClaims(claims) {
  const groups = new Map([...GROUPS.map(([title]) => [title, []]), ['Other facts', []]]);
  for (const claim of claims) {
    // Personal data is always a contact; "Contact person" must not be caught by another word.
    const hit = claim.pii ? ['Contacts'] : GROUPS.find(([, pattern]) => pattern.test(claim.fact));
    groups.get(hit ? hit[0] : 'Other facts').push(claim);
  }
  return [...groups].filter(([, list]) => list.length);
}

function Money({ value }) {
  const shown = useCountUp(value);
  return inr(shown);
}

function NoAccount() {
  const recents = getRecents();
  return (
    <Empty title="No account open">
      <p>Search for a company to open its brief.</p>
      <Link className="btn" to="/search">
        Go to search
      </Link>
      {recents.length > 0 && (
        <p className="chips">
          Recent{' '}
          {recents.map((r) => (
            <Link key={r.id} className="chip" to={`/account/${encodeURIComponent(r.id)}`}>
              {r.name}
            </Link>
          ))}
        </p>
      )}
    </Empty>
  );
}

function BriefFor({ id }) {
  const [ahead, setAhead] = useState(0);
  const { data, source, reason, error, loading, reload } = useRequest((o) => api.account(id, ahead, o), `${id}|${ahead}`, {
    keepPrevious: true,
  });

  useEffect(() => {
    if (data) addRecent(data.account_id, data.legal_name);
  }, [data]);

  if (error?.kind === 'notFound') {
    return (
      <Empty title="No account matches">
        <p>There is no account with the ID “{id}” in this dataset.</p>
        <Link className="btn" to="/search">
          Search again
        </Link>
      </Empty>
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} what="the brief" />;
  if (!data) return <Loading label="Loading the brief" rows={5} />;

  const { identity } = data;
  return (
    <article className={`brief ${loading ? 'is-stale' : ''}`} aria-busy={loading}>
      <SourceNotice source={source} reason={reason} onRetry={reload} />
      <header className="brief-head">
        <div className="brief-title">
          <h1>{data.legal_name}</h1>
          <div className="brief-identity">
            <StateBadge state={identity.state} />
            {data.stage && <span className="stage">{data.stage}</span>}
          </div>
        </div>
        <Ring value={identity.confidence} label="Confidence in identity" />
        <dl className="facts">
          <div>
            <dt>Bought so far</dt>
            <dd>
              <Money value={data.lifetime_value_inr} />
            </dd>
          </div>
          <div>
            <dt>Last order</dt>
            <dd>{data.last_order_days === null ? 'No orders' : ago(data.last_order_days)}</dd>
          </div>
        </dl>
      </header>

      <div className="brief-grid">
        <aside className="brief-side">
          <PitchCard key={data.account_id} pitch={data.pitch} />
          <VoiceBrief brief={data} />
          <RecordStrip merged={identity.merged} />
          <p className="brief-more">
            <Link to={`/how/graph?account=${data.account_id}`}>See the graph</Link>
            <Link to={`/how/confidence?account=${data.account_id}`}>Check the confidence</Link>
          </p>
        </aside>
        <div className="brief-main">
          <div className="ahead">
            <p id="ahead-label">Confidence as of</p>
            <div role="group" aria-labelledby="ahead-label" className="segmented">
              {AHEAD.map(([days, label]) => (
                <button key={days} type="button" aria-pressed={ahead === days} onClick={() => setAhead(days)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {data.claims.length === 0 && (
            <Empty title="No facts yet">
              <p>This account has no claims with sources.</p>
            </Empty>
          )}
          {groupClaims(data.claims).map(([title, claims]) => (
            <section key={title}>
              <h2 className="section-title">{title}</h2>
              <ul className="claims">
                {claims.map((claim, i) => (
                  <ClaimRow key={`${claim.fact}|${claim.value}|${i}`} claim={claim} />
                ))}
              </ul>
            </section>
          ))}
          {data.claims.length > 0 && (
            <p className="muted small">
              Tap a fact to see where it came from. The marks on each bar are 50% (Probable) and 85% (Confirmed).
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

export default function Brief() {
  const { id } = useParams();
  // key resets open rows and the date view when moving between accounts.
  return id ? <BriefFor key={id} id={id} /> : <NoAccount />;
}
