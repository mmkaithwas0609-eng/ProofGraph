import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { motionOK, useCountUp } from '../motion.js';
import PageIntro from '../components/PageIntro.jsx';
import AccountPicker from '../components/AccountPicker.jsx';
import ConfidenceBar from '../components/ConfidenceBar.jsx';
import Formula from '../components/Formula.jsx';
import StateBadge from '../components/StateBadge.jsx';
import SourceTag, { colorOf } from '../components/SourceTag.jsx';
import FlowField from '../fx/FlowField.jsx';
import { ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const STEPS = [
  ['Collect', 'Records arrive from every channel, each with its own spelling.'],
  ['Clean', 'Pvt Ltd, M/s, Shree and Sri, capitals and spaces stop mattering.'],
  ['Match', 'Pairs that share something are scored. Weak and blocked pairs stay apart.'],
  ['Claims', 'Each fact keeps its sources, its age and a confidence.'],
  ['Show', 'The rep sees one customer, with the proof one tap away.'],
];
const SECONDS = 5;

function Count({ value }) {
  const shown = useCountUp(value, 1000);
  return typeof value === 'number' ? Math.round(shown).toLocaleString('en-IN') : '—';
}

function Stage({ step, example }) {
  if (step === 0 || step === 1) {
    return (
      <ul className={`raw-cards ${step === 1 ? 'is-clean' : ''}`}>
        {example.raw.map((r, i) => (
          <li key={r.record_id} style={{ '--c': colorOf(r.type), '--i': i }}>
            <SourceTag type={r.type} />
            <strong className="raw-name">{r.fields.company_name || 'No name given'}</strong>
            {step === 1 && <strong className="clean-name">{r.clean_name || 'nothing to compare'}</strong>}
            <span className="muted small">
              {r.fields.gstin || r.fields.phone || r.fields.email || 'no identifier'}
              {r.fields.pin && `, PIN ${r.fields.pin}`}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (step === 2) {
    return (
      <div>
        <p>
          {example.pairs_compared} pairs compared inside this company. {example.links_total} are strong enough to join on their own.
        </p>
        <ul className="link-list">
          {example.links.slice(0, 7).map((l, i) => (
            <li key={`${l.a}${l.b}`} style={{ '--i': i }}>
              <Link to={`/how/scoring?a=${l.a}&b=${l.b}`}>
                <code>{l.a}</code>
                <span className="wire" aria-hidden="true" />
                <code>{l.b}</code>
                <span className="link-why">{l.clues.slice(0, 3).join(', ')}</span>
                <b>{l.p > 0.9995 ? '>0.999' : l.p.toFixed(3)}</b>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (step === 3) {
    return (
      <ul className="claim-list">
        {example.claims.map((c, i) => (
          <li key={`${c.fact}${c.value}`} style={{ '--i': i }}>
            <span className="muted small">{c.fact}</span>
            <strong>{c.value}</strong>
            <ConfidenceBar value={c.confidence} state={c.state} label={`Confidence in ${c.fact}`} />
            <span className="muted small">
              {c.sources} {c.sources === 1 ? 'source' : 'sources'}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="final-card">
      <div className="final-threads" aria-hidden="true">
        {example.raw.map((r) => (
          <i key={r.record_id} style={{ background: colorOf(r.type) }} />
        ))}
      </div>
      <h3>{example.name}</h3>
      <p>
        {example.raw.length} records became one customer with {example.claims_total} facts.
      </p>
      <p className="final-facts">
        {example.claims.slice(0, 3).map((c) => (
          <span key={`${c.fact}${c.value}`}>
            {c.fact} <StateBadge state={c.state} />
          </span>
        ))}
      </p>
      <div className="actions">
        <Link className="btn" to={`/account/${example.account_id}`}>
          Open the brief
        </Link>
        <Link className="btn btn-plain" to={`/how/graph?account=${example.account_id}`}>
          See it as a graph
        </Link>
      </div>
    </div>
  );
}

export default function Pipeline() {
  const [params, setParams] = useSearchParams();
  const account = params.get('account') || '';
  const { data, source, reason, error, reload } = useRequest((o) => api.pipeline(account, o), `p|${account}`, { keepPrevious: true });
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(motionOK);

  useEffect(() => {
    if (!playing || !data) return undefined;
    const timer = setTimeout(() => (step === STEPS.length - 1 ? setPlaying(false) : setStep(step + 1)), SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [playing, step, data]);

  const go = (n) => {
    setPlaying(false);
    setStep(n);
  };
  const s = data?.steps;
  const counts = s && [
    [s.collected, 'records in'],
    [s.cleaned, `clean names, from ${s.spellings} spellings`],
    [s.candidate_pairs, `pairs scored, of ${s.possible_pairs.toLocaleString('en-IN')} possible`],
    [s.claims, 'facts with sources'],
    [s.accounts, 'customers and leads'],
  ];

  return (
    <div className="lab">
      <PageIntro title="Pipeline">
        Follow one real company through the five steps that turn scattered records into one trusted profile.
      </PageIntro>
      <SourceNotice source={source} reason={reason} onRetry={reload} />
      {error && <ErrorState error={error} onRetry={reload} what="the pipeline" />}
      {!data && !error && <Loading label="Loading the pipeline" rows={4} />}
      {data && (
        <>
          <div className="flow-box">
            <FlowField byType={data.by_type} step={step} />
            <ol className="flow">
              {STEPS.map(([name], i) => (
                <li key={name} className={i === step ? 'now' : i < step ? 'done' : ''}>
                  <button type="button" onClick={() => go(i)} aria-current={i === step ? 'step' : undefined}>
                    <span className="flow-name">{name}</span>
                    <span className="flow-count">
                      <Count value={counts[i][0]} />
                    </span>
                    <span className="flow-unit">{counts[i][1]}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>

          <section className="panel stage-panel" aria-live="polite">
            <div className="panel-head">
              <div>
                <h2>
                  {STEPS[step][0]}: {data.example.name}
                </h2>
                <p className="muted">{STEPS[step][1]}</p>
              </div>
              <button
                type="button"
                className="btn btn-plain btn-small"
                onClick={() => {
                  if (!playing && step === STEPS.length - 1) setStep(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? 'Pause' : 'Play'}
              </button>
            </div>
            {playing && <span key={step} className="stage-timer" style={{ animationDuration: `${SECONDS}s` }} />}
            <div key={`${step}${data.example.account_id}`} className="stage-body">
              <Stage step={step} example={data.example} />
            </div>
          </section>

          <div className="lab-controls">
            <AccountPicker
              label="Follow another company"
              value={data.example.name}
              onPick={(id) => {
                setParams({ account: id }, { replace: true });
                setStep(0);
              }}
            />
          </div>

          <dl className="summary wide">
            <div>
              <dt>Pairs strong enough to join</dt>
              <dd>
                <Count value={s.merged} />
              </dd>
            </div>
            <div>
              <dt>Pairs blocked by a different PAN</dt>
              <dd>
                <Count value={s.blocked_by_pan} />
              </dd>
            </div>
            <div>
              <dt>Pairs sent to a person</dt>
              <dd>
                <Count value={s.sent_to_review} />
              </dd>
            </div>
            <div>
              <dt>Supporting signals, never merged</dt>
              <dd>
                <Count value={s.signals} />
              </dd>
            </div>
          </dl>

          <Formula
            general="possible pairs = n × (n − 1) / 2, but only pairs that share a GSTIN, PAN, phone, mail domain, name word, PIN or district are scored"
            filled={`${s.possible_pairs.toLocaleString('en-IN')} possible, ${s.candidate_pairs.toLocaleString('en-IN')} scored (${((100 * s.candidate_pairs) / s.possible_pairs).toFixed(0)}%), ${s.merged.toLocaleString('en-IN')} joined`}
          >
            <p>A pair joins when p ≥ 0.90, it has at least 2 independent points, and the PANs do not conflict.</p>
          </Formula>
        </>
      )}
    </div>
  );
}
