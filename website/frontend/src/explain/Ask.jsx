import { useState } from 'react';
import DEMO_RESPONSE from '../mocks/ask.json';
import { askWithDemoOnApiFailureWithTimeout } from '../api.js';
import { useRequest } from '../useRequest.js';
import StateBadge from '../components/StateBadge.jsx';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import { useDataset } from '../lib/dataset.js';
import './ask.css';

const TRY = {
  real: [
    'Who has a tender for a BLDC drone motor?',
    'Which companies are registered for batteries?',
    'Which department wants a rescue drone?',
  ],
  synthetic: ['Who bought LiDAR?', 'Who bought flight controllers?', 'Which companies are hiring?'],
};

const VECTOR_MODELS = ['nomic-embed-text', 'mxbai-embed-large', 'bge-m3'];

function demoResponse(question, vectorModel) {
  return {
    ...DEMO_RESPONSE,
    question,
    vector_model: vectorModel,
  };
}

function ScoreBar({ label, raw, scaled }) {
  const value = Number.isFinite(scaled) ? Math.max(0, Math.min(1, scaled)) : 0;
  return (
    <div className="ask-score">
      <span>{label}</span>
      <span className="scorebar" aria-hidden="true">
        <i style={{ width: `${value * 100}%` }} />
      </span>
      <output>{raw === null || raw === undefined ? '—' : Number(raw).toFixed(3)}</output>
    </div>
  );
}

function Hit({ hit, column }) {
  const score =
    column === 'keyword'
      ? [['BM25 raw', hit.bm25_raw, hit.bm25_scaled]]
      : column === 'vector'
        ? [['Cosine raw', hit.cosine_raw, hit.cosine_scaled]]
        : [
            ['Cosine raw', hit.cosine_raw, hit.cosine_scaled],
            ['BM25 raw', hit.bm25_raw, hit.bm25_scaled],
            ['Fused', hit.fused_raw, hit.fused_scaled],
          ];
  return (
    <li className="ask-hit">
      <p>{hit.text}</p>
      <div className="ask-hit-meta">
        <StateBadge state={hit.state} />
        <span>{Math.round(hit.confidence * 100)}% evidence confidence</span>
      </div>
      {score.map(([label, raw, scaled]) => (
        <ScoreBar key={label} label={label} raw={raw} scaled={scaled} />
      ))}
    </li>
  );
}

function SourceLink({ fact }) {
  if (!fact.source_url) return null;
  return (
    <>
      {' '}
      <a href={fact.source_url} target="_blank" rel="noreferrer">
        Check the source
      </a>
    </>
  );
}

function HitColumn({ title, hits, column }) {
  return (
    <section className="ask-column">
      <h2 className="section-title">{title}</h2>
      {hits.length ? (
        <ol className="ask-hits">
          {hits.map((hit) => (
            <Hit key={hit.fact_id} hit={hit} column={column} />
          ))}
        </ol>
      ) : (
        <p className="muted small">No matching facts.</p>
      )}
    </section>
  );
}

function Metric({ label, value, percent = false }) {
  return (
    <span className="ask-metric">
      <strong>{label}</strong> {percent ? `${(value * 100).toFixed(1)}%` : `${value.toFixed(2)}s`}
    </span>
  );
}

function CitationChip({ factId, fact, expanded, onClick }) {
  const title = fact ? `${fact.text} · confidence ${fact.confidence} · ${fact.state}` : factId;
  return (
    <button className="citation-chip" type="button" title={title} aria-expanded={expanded} onClick={onClick}>
      [{factId}]
    </button>
  );
}

export default function Ask() {
  const { used } = useDataset();
  const examples = TRY[used === 'real' ? 'real' : 'synthetic'];
  const [question, setQuestion] = useState('');
  const [vectorModel, setVectorModel] = useState(VECTOR_MODELS[0]);
  const [submitted, setSubmitted] = useState(null);
  const [requestNumber, setRequestNumber] = useState(0);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [selectedCitation, setSelectedCitation] = useState(null);
  const requestKey = submitted ? `${requestNumber}|${submitted.question}|${submitted.vectorModel}` : null;
  const { data, source, reason, error, loading } = useRequest(
    ({ signal }) =>
      askWithDemoOnApiFailureWithTimeout({
        question: submitted.question,
        vectorModel: submitted.vectorModel,
        llm: submitted.llm,
        demoResponse: () => demoResponse(submitted.question, submitted.vectorModel),
        signal,
      }),
    requestKey,
  );

  function submit(event) {
    event.preventDefault();
    ask(question);
  }

  function ask(text) {
    const value = text.trim();
    if (!value) return;
    setQuestion(value);
    setSubmitted({ question: value, vectorModel, llm: null });
    setRequestNumber((number) => number + 1);
  }

  const top = data?.fused_top8?.[0];
  const alpha = 0.3;
  const factsById = Object.fromEntries(
    [...(data?.keyword_hits || []), ...(data?.vector_hits || []), ...(data?.fused_top8 || [])].map((fact) => [fact.fact_id, fact]),
  );
  const keptSentences = data?.answer_sentences?.filter((sentence) => sentence.kept) || [];
  const removedSentences = data?.answer_sentences?.filter((sentence) => !sentence.kept) || [];
  const directFacts = data?.direct_facts?.length ? data.direct_facts : data?.fused_top8 || [];
  return (
    <article className="ask-page">
      <h1>Ask about the evidence</h1>
      <p className="ask-description">
        Finds scored customer facts with keywords and local vectors; the evidence rules—not AI—set each fact’s confidence and state.
      </p>
      <form className="ask-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="ask-question">
          Question
        </label>
        <div className="searchbox">
          <input
            id="ask-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={examples[0]}
            maxLength={500}
          />
          <button type="submit" className="btn btn-hot" disabled={loading}>
            Ask
          </button>
        </div>
        <p className="chips start">
          Try
          {examples.map((text) => (
            <button key={text} type="button" className="chip" disabled={loading} onClick={() => ask(text)}>
              {text}
            </button>
          ))}
        </p>
        <div className="ask-controls">
          <label>
            Vector model
            <select value={vectorModel} onChange={(event) => setVectorModel(event.target.value)}>
              {VECTOR_MODELS.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </label>
          <label>
            LLM
            <select value="local-default" disabled aria-label="LLM (configured locally)">
              <option value="local-default">Local default</option>
            </select>
          </label>
        </div>
      </form>

      <p className="ask-explanation">
        Keyword and vector search find existing, rule-scored facts; they never create facts or change evidence states.
      </p>
      <button className="btn btn-plain btn-small" type="button" aria-expanded={formulaOpen} onClick={() => setFormulaOpen((open) => !open)}>
        {formulaOpen ? 'Hide the formula' : 'Show the formula'}
      </button>
      <div id="ask-formula" className="ask-formula" hidden={!formulaOpen}>
        <strong>Hybrid score</strong>
        <code>s(d) = alpha*cos_hat + (1-alpha)*bm25_hat</code>
        <code>
          {top
            ? data?.mode === 'keyword_only'
              ? `BM25 score = ${Number(top.bm25_scaled ?? 0).toFixed(3)}`
              : `${alpha.toFixed(1)} × ${Number(top.cosine_scaled ?? 0).toFixed(3)} + ${(1 - alpha).toFixed(1)} × ${Number(top.bm25_scaled ?? 0).toFixed(3)} = ${Number(top.fused_scaled ?? 0).toFixed(3)}`
            : 'Run a search to show the top result’s score.'}
        </code>
      </div>

      {source === 'demo' && <p className="ask-source">Demo data</p>}
      {source === 'fallback' && (
        <p className="ask-source" role="status">
          Saved demo data · {reason}
        </p>
      )}
      {data && data.mode === 'keyword_only' && (
        <p className="ask-source" role="status">
          Showing keyword-only results.
        </p>
      )}
      {data && data.llm_status === 'offline' && (
        <p className="ask-source" role="status">
          LLM offline
        </p>
      )}
      {data && data.fallback_used === 'local_llama3.2:3b' && (
        <p className="ask-source" role="status">
          Local fallback used: llama3.2:3b
        </p>
      )}
      {data && data.fallback_used === 'keyword_only' && (
        <p className="ask-source" role="status">
          Keyword-only answer fallback
        </p>
      )}
      {loading && <Loading label="Searching facts" />}
      {error && <ErrorState error={error} what="facts" />}
      {data && !loading && (
        <>
          <section className="ask-answer" aria-label="Grounded answer">
            <h2>Answer</h2>
            <div className="ask-metrics">
              {/* With no model there is no written answer to score, so zeros here would mislead. */}
              {data.llm_status !== 'offline' && (
                <>
                  <Metric label="G" value={data.groundedness} percent />
                  <Metric label="Faithfulness" value={data.faithfulness} percent />
                  <Metric label="A" value={data.assurance} percent />
                </>
              )}
              <Metric label="Time" value={data.seconds} />
            </div>
            {keptSentences.length > 0 ? (
              <ul className="ask-answer-list">
                {keptSentences.map((sentence, index) => (
                  <li key={`${sentence.text}-${index}`}>
                    <span>{sentence.text.replace(/\s*\[F-[0-9a-f]{8}\]/gi, '')}</span>
                    {sentence.fact_ids.map((factId) => {
                      const fact = factsById[factId];
                      return (
                        <CitationChip
                          key={factId}
                          factId={factId}
                          fact={fact}
                          expanded={selectedCitation === factId}
                          onClick={() => setSelectedCitation((current) => (current === factId ? null : factId))}
                        />
                      );
                    })}
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="ask-final">{data.fused_top8.length ? data.final_answer.split('\n', 1)[0] : data.final_answer}</p>
                {directFacts.length > 0 && (
                  <div className="ask-direct-records">
                    <h3>Direct from records</h3>
                    <ul className="ask-answer-list">
                      {directFacts.map((fact) => (
                        <li key={fact.fact_id}>
                          <CitationChip
                            factId={fact.fact_id}
                            fact={fact}
                            expanded={selectedCitation === fact.fact_id}
                            onClick={() => setSelectedCitation((current) => (current === fact.fact_id ? null : fact.fact_id))}
                          />
                          <span> {fact.text}</span>
                          <SourceLink fact={fact} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
            {selectedCitation && factsById[selectedCitation] && (
              <aside className="ask-citation-detail">
                <strong>
                  {selectedCitation} · {factsById[selectedCitation].state}
                </strong>
                <p>{factsById[selectedCitation].text}</p>
                <span>Evidence confidence: {Math.round(factsById[selectedCitation].confidence * 100)}%</span>
                <SourceLink fact={factsById[selectedCitation]} />
              </aside>
            )}
            {removedSentences.length > 0 && (
              <div className="ask-removed">
                <h3>Removed by grounding checks</h3>
                <ul>
                  {removedSentences.map((sentence, index) => (
                    <li key={`${sentence.text}-${index}`}>
                      <s>{sentence.text}</s>
                      <span>Reason: {sentence.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          {data.fused_top8.length === 0 && (
            <Empty title="No matching facts">
              <p>Try a product, company name, GSTIN, or PIN.</p>
            </Empty>
          )}
          <div className="ask-columns">
            <HitColumn title="Keyword hits" hits={data.keyword_hits} column="keyword" />
            <HitColumn title="Vector hits" hits={data.vector_hits} column="vector" />
            <HitColumn title="Fused top 8" hits={data.fused_top8} column="fused" />
          </div>
        </>
      )}
    </article>
  );
}
