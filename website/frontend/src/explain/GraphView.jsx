import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useRequest } from '../useRequest.js';
import { signed } from '../lib/scoring.js';
import { ago, typeName } from '../format.js';
import AccountScene from '../fx/AccountScene.jsx';
import NetworkScene from '../fx/NetworkScene.jsx';
import PageIntro from '../components/PageIntro.jsx';
import AccountPicker from '../components/AccountPicker.jsx';
import Formula from '../components/Formula.jsx';
import StateBadge from '../components/StateBadge.jsx';
import { colorOf, SOURCE_COLOR } from '../components/SourceTag.jsx';
import { ErrorState, Loading, SourceNotice } from '../components/States.jsx';

const EXTRAS = [
  ['contact', 'Contacts'],
  ['product', 'Products'],
  ['pin', 'PIN codes'],
];
const linkId = (e) => `${e.from}|${e.to}|${e.kind}`;

function Details({ graph, picked }) {
  if (picked?.edge) {
    const e = picked.edge;
    return (
      <>
        <h2>{e.label}</h2>
        <p className="muted">
          <code>{e.from}</code> and <code>{e.to}</code> join at p = {e.p > 0.9995 ? 'over 0.999' : e.p.toFixed(3)} with {e.points} points.
        </p>
        <ul className="mini-clues">
          {e.clues.map((c) => (
            <li key={c.label}>
              <span>{c.label}</span>
              <b>{signed(c.weight, 1)}</b>
            </li>
          ))}
        </ul>
        <Link className="btn btn-small" to={`/how/scoring?a=${e.from}&b=${e.to}`}>
          Open in the Scoring Lab
        </Link>
      </>
    );
  }
  const node = graph.nodes.find((n) => n.id === picked?.node) || graph.nodes[0];
  const links = graph.edges.filter((e) => e.from === node.id || e.to === node.id);
  if (node.kind === 'company') {
    return (
      <>
        <h2>{node.label}</h2>
        <p>
          <StateBadge state={node.state} />{' '}
          {node.confidence !== null && <span className="muted">at {node.confidence > 0.995 ? 'over 0.99' : node.confidence}</span>}
        </p>
        <p className="muted">
          {graph.counts.records} records held together by {graph.counts.joins} links, plus {graph.counts.signals} supporting{' '}
          {graph.counts.signals === 1 ? 'signal' : 'signals'}.
        </p>
        <Link className="btn btn-small" to={`/account/${graph.account_id}`}>
          Open the brief
        </Link>
      </>
    );
  }
  if (node.kind === 'record') {
    return (
      <>
        <h2>{node.label}</h2>
        <p className="muted">
          <code>{node.record_id}</code>, {typeName(node.type)}, seen {ago(node.days_ago)}
        </p>
        {node.gstin && <p>GSTIN {node.gstin}</p>}
        <p className="muted small">
          {node.signal
            ? 'A signal supports the account. It never merges records.'
            : `${links.length} links. Pick a red link to see its score.`}
        </p>
      </>
    );
  }
  const kinds = { contact: 'Contact', product: 'Product', pin: 'PIN code' };
  return (
    <>
      <h2>{node.label}</h2>
      <p className="muted">
        {kinds[node.kind]} on {links.length} {links.length === 1 ? 'record' : 'records'}
        {node.district ? `, ${node.district}` : ''}.
      </p>
      {node.kind === 'contact' && <p className="muted small">Personal data is masked on these pages.</p>}
    </>
  );
}

// The evidence as a list: the same links as the red arcs, for the keyboard, screen readers and quick picking.
function Evidence({ graph, picked, step, onPick, onHover }) {
  const joins = graph.edges.filter((e) => e.kind === 'match');
  return (
    <ol className="evidence-list" aria-label="Links between records">
      {joins.map((e, i) => (
        <li key={linkId(e)} className={i < step ? 'done' : i === step ? 'now' : ''}>
          <button
            type="button"
            aria-pressed={picked?.id === linkId(e)}
            onClick={() => onPick(picked?.id === linkId(e) ? null : { id: linkId(e), edge: e })}
            onPointerEnter={() => onHover(linkId(e))}
            onPointerLeave={() => onHover(null)}
          >
            <span>{e.label}</span>
            <small>
              {e.from} and {e.to}
            </small>
            <b>{e.points} pts</b>
          </button>
        </li>
      ))}
    </ol>
  );
}

function StageTools({ tools, box }) {
  return (
    <div className="stage-tools" role="group" aria-label="View">
      <button type="button" aria-label="Zoom in" onClick={() => tools.current?.zoom(1.25)}>
        +
      </button>
      <button type="button" aria-label="Zoom out" onClick={() => tools.current?.zoom(0.8)}>
        −
      </button>
      <button
        type="button"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.()?.catch(() => {}))}
      >
        Full screen
      </button>
    </div>
  );
}

export default function GraphView() {
  const [params, setParams] = useSearchParams();
  const chosen = params.get('account') || '';
  const whole = params.get('view') === 'all';
  const example = useRequest((o) => api.pipeline('', o), chosen ? null : 'example');
  const account = chosen || example.data?.example.account_id || '';
  const one = useRequest((o) => api.graph(account, o), account || null, { keepPrevious: true });
  const all = useRequest((o) => api.network(o), whole ? 'network' : null);
  const { data, error, reload } = one;
  const [picked, setPicked] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const [step, setStep] = useState(-1);
  const tools = useRef(null);
  const box = useRef(null);

  const shown = useMemo(() => {
    if (!data) return null;
    const nodes = data.nodes.filter((n) => !hidden.has(n.kind));
    const ids = new Set(nodes.map((n) => n.id));
    return { ...data, nodes, edges: data.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) };
  }, [data, hidden]);

  const show = (id) => {
    setPicked(null);
    setHovered(null);
    setParams(id ? { account: id } : { ...(chosen && { account: chosen }), view: 'all' }, { replace: true });
  };
  const source = whole ? all : one;
  const problem = whole ? all.error : error || example.error;
  const joins = shown?.counts.joins ?? 0;

  return (
    <div className="lab">
      <PageIntro title="Knowledge graph">
        One customer, drawn as the records behind it. Red links are the evidence that joined two records: pick one to see its clues and
        points.
      </PageIntro>
      <div className="lab-controls">
        <div className="segmented" role="group" aria-label="What to draw">
          <button type="button" aria-pressed={!whole} onClick={() => show(account)}>
            One customer
          </button>
          <button type="button" aria-pressed={whole} onClick={() => show('')}>
            Whole network
          </button>
        </div>
        <AccountPicker value={data?.name} onPick={(id) => show(id)} />
        <div className="toggles" role="group" aria-label="Show on the graph">
          {!whole &&
            EXTRAS.map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                className="toggle"
                aria-pressed={!hidden.has(kind)}
                onClick={() => {
                  const next = new Set(hidden);
                  if (!next.delete(kind)) next.add(kind);
                  setHidden(next);
                  setPicked(null);
                }}
              >
                {label}
              </button>
            ))}
          <button
            type="button"
            className="toggle"
            onClick={() => {
              setPicked(null);
              tools.current?.replay();
            }}
          >
            Replay
          </button>
        </div>
      </div>
      <SourceNotice source={source.source} reason={source.reason} onRetry={source.reload} />
      {problem && (
        <ErrorState
          error={problem}
          onRetry={whole ? all.reload : error ? reload : example.reload}
          what={whole ? 'the network' : 'the graph'}
        />
      )}
      {!problem && (whole ? !all.data : !shown) && <Loading label="Drawing the graph" rows={4} />}

      {whole && all.data && (
        <div className="stage-3d is-whole" ref={box}>
          <NetworkScene
            data={all.data}
            tools={tools}
            onOpen={show}
            label={`All ${all.data.accounts.length} accounts and ${all.data.records} records in 3D. Use the company box to open one.`}
          />
          <StageTools tools={tools} box={box} />
          <div className="stage-read">
            <b>{all.data.accounts.length}</b> accounts <b>{all.data.records}</b> records{' '}
            <b>{all.data.accounts.filter((a) => a.alert).length}</b> alerts
          </div>
          <Legend types={Object.keys(SOURCE_COLOR)} whole />
          <p className="stage-tip">Drag to turn it. Click a customer to go inside.</p>
        </div>
      )}

      {!whole && shown && (
        <>
          <div className="graph-grid">
            <div className="stage-3d" ref={box}>
              <AccountScene
                graph={shown}
                picked={picked}
                hovered={hovered}
                onPick={setPicked}
                onStep={setStep}
                tools={tools}
                label={`${shown.name} in 3D: ${shown.nodes.length} nodes, ${shown.edges.length} links. The links are listed beside the picture.`}
              />
              <StageTools tools={tools} box={box} />
              <div className={`stage-read ${step >= joins ? 'is-done' : ''}`}>
                <b>{Math.max(0, Math.min(step, joins))}</b> of <b>{joins}</b> links joined
                <span className="stage-pips" aria-hidden="true">
                  {Array.from({ length: Math.min(joins, 24) }, (_, i) => (
                    <i key={i} className={i < step ? 'on' : ''} />
                  ))}
                </span>
              </div>
              <Legend types={Object.keys(SOURCE_COLOR).filter((t) => shown.nodes.some((n) => n.type === t))} />
              <p className="stage-tip">Drag to turn it. Click anything to look closer.</p>
            </div>
            <aside className="panel graph-details">
              <div aria-live="polite" key={picked?.id || picked?.node || 'none'} className="details-in">
                <Details graph={shown} picked={picked} />
              </div>
              <Evidence graph={shown} picked={picked} step={step} onPick={setPicked} onHover={setHovered} />
            </aside>
          </div>
          <Formula
            general="link strength = the match score of the two records; an account is held together by its strongest links"
            filled={`${shown.counts.records} records need ${joins} links. The weakest one has p = ${Math.min(
              1,
              ...shown.edges.filter((e) => e.kind === 'match').map((e) => e.p),
            ).toFixed(3)}`}
          >
            <p>Only the strongest path is drawn, so the picture stays readable. Weaker links between the same records also exist.</p>
          </Formula>
        </>
      )}
    </div>
  );
}

function Legend({ types, whole }) {
  return (
    <ul className="legend">
      {types.map((t) => (
        <li key={t} style={{ '--c': colorOf(t) }}>
          {typeName(t)}
        </li>
      ))}
      {whole && <li className="legend-pair">pair waiting for a person</li>}
    </ul>
  );
}
