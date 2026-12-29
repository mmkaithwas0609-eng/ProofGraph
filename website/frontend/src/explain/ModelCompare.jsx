import { useEffect, useMemo, useState } from 'react';
import { getModelBenchmarks, startModelBenchmark } from '../api.js';
import './ask.css';

function percentage(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—';
}

function seconds(value) {
  return Number.isFinite(value) ? `${value.toFixed(2)} s` : '—';
}

function statusLabel(status) {
  return (status || 'unknown').replaceAll('_', ' ');
}

function GroundednessChart({ results }) {
  const rows = results || [];
  const height = Math.max(50, rows.length * 22);
  return (
    <svg className="model-chart" viewBox={`0 0 520 ${height}`} role="img" aria-label="Groundedness by model pair">
      {rows.map((row, index) => {
        const y = index * 22 + 15;
        const value = Number.isFinite(row.groundedness) ? Math.max(0, Math.min(1, row.groundedness)) : 0;
        const label = `${row.vector_model} / ${row.llm}`;
        return (
          <g key={label}>
            <title>{`${label}: ${percentage(row.groundedness)} (${statusLabel(row.status)})`}</title>
            <text x="0" y={y} className="model-chart-label">
              {label}
            </text>
            <rect x="260" y={y - 11} width="230" height="12" rx="6" className="model-chart-track" />
            <rect x="260" y={y - 11} width={230 * value} height="12" rx="6" className="model-chart-bar" />
          </g>
        );
      })}
    </svg>
  );
}

function MachineTable({ machine, report }) {
  const results = Array.isArray(report.results) ? report.results : [];
  const chosen = report.chosen_for_demo;
  return (
    <section className="model-machine">
      <h2>{machine}</h2>
      <p className="muted small">Saved {report.generated_at ? new Date(report.generated_at).toLocaleString() : 'time unavailable'}</p>
      <div className="model-table-scroll">
        <table className="model-table">
          <thead>
            <tr>
              <th>Vector model</th>
              <th>LLM</th>
              <th>Hit@8</th>
              <th>Groundedness</th>
              <th>Faithfulness</th>
              <th>Accuracy</th>
              <th>Seconds</th>
              <th>GPU MiB</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {results.map((row) => {
              const isDemo = Boolean(row.chosen_for_demo) || (chosen && row.vector_model === chosen.vector_model && row.llm === chosen.llm);
              return (
                <tr key={`${row.vector_model}|${row.llm}`} className={isDemo ? 'model-demo-pair' : ''}>
                  <td>{row.vector_model}</td>
                  <td>{row.llm}</td>
                  <td>{percentage(row['hit@8'])}</td>
                  <td>{percentage(row.groundedness)}</td>
                  <td>{percentage(row.faithfulness)}</td>
                  <td>{row.answer_accuracy || '—'}</td>
                  <td>{seconds(row.median_seconds)}</td>
                  <td>{Number.isFinite(row.peak_gpu_memory_mib) ? row.peak_gpu_memory_mib : '—'}</td>
                  <td title={row.detail || undefined}>{isDemo ? 'Chosen for demo' : statusLabel(row.status)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3>Groundedness by pair</h3>
      <GroundednessChart results={results} />
    </section>
  );
}

export default function ModelCompare() {
  const [snapshot, setSnapshot] = useState({ machines: {}, current_run: { running: false, progress: 0 } });
  const [pollToken, setPollToken] = useState(0);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const currentRun = snapshot.current_run || {};
  const machines = useMemo(() => Object.entries(snapshot.machines || {}), [snapshot.machines]);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const data = await getModelBenchmarks({ signal: controller.signal });
        setSnapshot({
          machines: data.machines && typeof data.machines === 'object' ? data.machines : {},
          current_run: data.current_run || { running: false, progress: 0 },
        });
        setError('');
        if (data.current_run?.running) timer = setTimeout(refresh, 1200);
      } catch (requestError) {
        if (!controller.signal.aborted) setError(requestError.message);
      }
    }
    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [pollToken]);

  async function runBenchmark() {
    setStarting(true);
    setError('');
    try {
      const current = await startModelBenchmark();
      setSnapshot((previous) => ({ ...previous, current_run: current }));
      setPollToken((value) => value + 1);
    } catch (requestError) {
      setError(
        requestError.kind === 'rejected'
          ? 'Models cannot run here. Start ProofGraph on a laptop with Ollama and run the benchmark there. If one is already running, wait for it to finish.'
          : requestError.message,
      );
    } finally {
      setStarting(false);
    }
  }

  return (
    <article className="model-compare-page">
      <h1>Compare local models</h1>
      <p className="model-compare-explanation">
        Compares local retrieval and answer quality so each laptop can choose a grounded, fast model pair.
      </p>
      <div className="model-run-controls">
        <button className="btn btn-hot" type="button" onClick={runBenchmark} disabled={starting || currentRun.running}>
          {currentRun.running ? 'Benchmark running' : 'Run on this laptop'}
        </button>
        {currentRun.running && (
          <div
            className="model-progress"
            role="progressbar"
            aria-label="Benchmark progress"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={currentRun.progress || 0}
          >
            <span style={{ width: `${Math.min(100, Math.max(0, currentRun.progress || 0))}%` }} />
          </div>
        )}
        {currentRun.current_pair && <span className="muted small">{currentRun.current_pair}</span>}
      </div>
      {error && (
        <p className="ask-source" role="alert">
          {error}
        </p>
      )}
      {currentRun.error && (
        <p className="ask-source" role="alert">
          {currentRun.error}
        </p>
      )}
      <button className="btn btn-plain btn-small" type="button" aria-expanded={formulaOpen} onClick={() => setFormulaOpen((open) => !open)}>
        {formulaOpen ? 'Hide the formula' : 'Show the formula'}
      </button>
      <div className="ask-formula" hidden={!formulaOpen}>
        <strong>Grounding and assurance</strong>
        <code>G = kept answer sentences / written answer sentences</code>
        <code>A = G × mean confidence of facts cited by kept sentences</code>
      </div>
      {machines.length ? (
        <div className="model-machines">
          {machines.map(([name, report]) => (
            <MachineTable key={name} machine={name} report={report} />
          ))}
        </div>
      ) : (
        <p className="muted">
          No laptop benchmark files are saved yet. Run the benchmark on each laptop and place both result JSON files in
          backend/eval/benchmark_results.
        </p>
      )}
    </article>
  );
}
