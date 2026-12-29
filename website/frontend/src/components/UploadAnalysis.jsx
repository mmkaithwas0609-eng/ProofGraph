// What one upload did, on the same page as Search: every uploaded row, the customer it joined and why,
// that customer's priority, and the merge check (customers touched by the upload are checked in
// priority order, most important first). The rep can download it as Excel or CSV.
// Shared by the app and the website.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useT } from '../i18n.js';
import Icon from './Icon.jsx';
import MergeChip from './MergeChip.jsx';
import CountUp from '../fx/CountUp.jsx';

const pct = (p) => (p == null ? '' : `${Math.min(99.9, p * 100).toFixed(p >= 0.995 ? 1 : 0)}%`);

export default function UploadAnalysis({ importId }) {
  const t = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showRows, setShowRows] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    api
      .uploadAnalysis(importId)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [importId]);

  if (error) return <p className="notice">{t('analysis.failed', { reason: error })}</p>;
  if (!data)
    return (
      <p className="upload-busy" role="status">
        <span className="spinner" aria-hidden="true" /> {t('analysis.loading')}
      </p>
    );

  const s = data.summary;
  const rows = showRows ? data.rows : data.rows.slice(0, 8);
  return (
    <section className="analysis" aria-label={t('analysis.title')}>
      <div className="section-heading">
        <h2>{t('analysis.title')}</h2>
        <span className="id">{data.import_id}</span>
      </div>
      <p className="muted analysis-file">
        {data.file_name}: {t('analysis.took', { ms: data.took_ms })}
      </p>

      <dl className="analysis-tiles">
        <div>
          <dt>{t('analysis.rows')}</dt>
          <dd>
            <CountUp value={s.rows} />
          </dd>
        </div>
        <div>
          <dt>{t('analysis.joined')}</dt>
          <dd>
            <CountUp value={s.joined_existing} />
          </dd>
        </div>
        <div>
          <dt>{t('analysis.new')}</dt>
          <dd>
            <CountUp value={s.new_customers} />
          </dd>
        </div>
        <div className={s.false_merges ? 'tile-bad' : ''}>
          <dt>{t('analysis.false')}</dt>
          <dd>
            <CountUp value={s.false_merges} />
          </dd>
        </div>
      </dl>

      <div className="row analysis-download">
        <a className="btn" href={api.uploadAnalysisUrl(data.import_id, 'xlsx')} download>
          <Icon name="file" size={18} /> {t('analysis.excel')}
        </a>
        <a className="btn btn-plain" href={api.uploadAnalysisUrl(data.import_id, 'csv')} download>
          {t('analysis.csv')}
        </a>
      </div>

      <h3 className="analysis-h3">{t('analysis.customers')}</h3>
      <p className="muted">{t('analysis.customers.help')}</p>
      <ol className="ledger priority-list">
        {data.customers.map((c) => (
          <li key={c.account_id}>
            <Link className="ledger-row" to={`/brief/${encodeURIComponent(c.account_id)}`}>
              <span className="rank" aria-label={`Priority rank ${c.rank}`}>
                #{c.rank}
              </span>
              <span className="ledger-main">
                <strong>{c.name}</strong>
                <span className="meta">
                  {[
                    c.stage,
                    c.rows_from_file === 1 ? t('analysis.fromFile.one') : t('analysis.fromFile', { n: c.rows_from_file }),
                    ...(c.why || []).slice(0, 1),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
                <MergeChip merge={c.merge} />
              </span>
              <span className="priority-score" title={t('today.score')}>
                <CountUp value={Math.round(c.priority)} />
              </span>
            </Link>
          </li>
        ))}
      </ol>

      <h3 className="analysis-h3">{t('analysis.everyRow')}</h3>
      <ol className="ledger analysis-rows">
        {rows.map((r) => (
          <li key={r.record_id} className="analysis-row">
            <span className="trace-step" aria-label={t('upload.line', { line: r.line })}>
              {r.line}
            </span>
            <div className="trace-main">
              <div className="trace-head">
                <strong>{r.name || r.record_id}</strong>
                <span className={`result-tag result-${r.result === 'New customer' ? 'new' : 'joined'}`}>
                  {r.result === 'New customer' ? t('analysis.result.new') : t('analysis.result.joined')}
                </span>
              </div>
              {r.result !== 'New customer' && r.customer && (
                <p className="trace-how">
                  {r.customer}: <b>{r.joined_by}</b>
                  {r.probability != null && <span className="trace-p">{pct(r.probability)}</span>}
                </p>
              )}
              <p className="meta">
                {t('analysis.priority', { p: Math.round(r.priority ?? 0), rank: r.rank ?? '–' })}
                {r.merge_check ? `, ${r.merge_check.toLowerCase()}` : ''}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {data.rows.length > 8 && (
        <button type="button" className="btn btn-plain btn-wide analysis-more" onClick={() => setShowRows((v) => !v)}>
          {showRows ? t('analysis.fewer') : t('analysis.all', { n: data.rows.length })}
        </button>
      )}
    </section>
  );
}
