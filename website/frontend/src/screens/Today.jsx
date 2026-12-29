// Today: who to approach first. Customers are ranked by how recent and how important they are;
// the top 20 have their merges checked first, so a false merge shows before the rep walks in.
// Refreshes by itself whenever the data changes on the server (the alert stream reports every change).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useT } from '../i18n.js';
import { useAlertsIfAny } from '../notify/AlertsProvider.jsx';
import Icon from '../components/Icon.jsx';
import MergeChip from '../components/MergeChip.jsx';
import CountUp from '../fx/CountUp.jsx';

const greetingKey = (hour) => (hour < 12 ? 'today.morning' : hour < 17 ? 'today.afternoon' : 'today.evening');

function useAgo(time) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(id);
  }, []);
  if (!time) return null;
  return Math.max(0, Math.floor((Date.now() - time) / 60000));
}

export default function Today({ showUpload = true }) {
  const t = useT();
  const { alerts, count, updatedAt } = useAlertsIfAny();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api.priority(30));
      setError('');
    } catch (e) {
      setError(e?.message || 'error');
    }
    setLoadedAt(Date.now());
  }, []);

  useEffect(() => {
    load();
  }, [load, updatedAt]);

  const minutes = useAgo(loadedAt);
  const now = new Date();
  const accounts = data?.accounts || [];
  const [next, ...rest] = accounts;

  return (
    <section className="today">
      <p className="dateline">
        {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        {minutes != null && <span className="updated">{minutes < 1 ? t('today.updated.now') : t('today.updated', { n: minutes })}</span>}
      </p>
      <h1>{t(greetingKey(now.getHours()))}</h1>

      {count > 0 && (
        <Link to="/alerts" className="alert-strip" role="status">
          <span className="alert-strip-count">{count}</span>
          <span>
            <strong>{count === 1 ? t('today.alerts.one') : t('today.alerts', { n: count })}</strong>
            <small>{alerts[0]?.account_name}</small>
          </span>
          <Icon name="chevron" size={18} className="row-chevron" />
        </Link>
      )}

      <p className="lede">
        {!data && !error ? t('today.loading') : accounts.length ? t('today.priority.lede', { n: data.checked_first }) : t('today.none')}
      </p>
      {error && <p className="notice">{t('today.error', { reason: error })}</p>}

      {next && (
        <Link className="next-visit" to={`/brief/${encodeURIComponent(next.account_id)}`}>
          <span className="next-label">{t('today.next')}</span>
          <strong className="next-name">{next.name}</strong>
          <span className="meta">{[next.stage, next.district].filter(Boolean).join(', ')}</span>
          {next.why?.length > 0 && <span className="next-pitch">{next.why.slice(0, 2).join('; ')}</span>}
          <span className="next-foot">
            <MergeChip merge={next.merge} />
            <span className="next-open">
              {t('today.open')} <Icon name="chevron" size={18} />
            </span>
          </span>
        </Link>
      )}

      {showUpload && (
        <Link to="/search#upload" className="quiet-row">
          <Icon name="upload" />
          <span>
            <strong>{t('upload.title')}</strong>
            <small>{t('upload.demo.help')}</small>
          </span>
          <Icon name="chevron" size={18} className="row-chevron" />
        </Link>
      )}

      {rest.length > 0 && (
        <>
          <div className="section-heading">
            <h2>{t('today.approach')}</h2>
            <span>{accounts.length}</span>
          </div>
          <ol className="ledger priority-list">
            {rest.map((x, i) => (
              <li key={x.account_id}>
                <Link className="ledger-row" to={`/brief/${encodeURIComponent(x.account_id)}`}>
                  <span className="rank" aria-label={`Rank ${i + 2}`}>
                    {i + 2}
                  </span>
                  <span className="ledger-main">
                    <strong>{x.name}</strong>
                    <span className="meta">{[x.stage, ...(x.why || []).slice(0, 1)].filter(Boolean).join(', ')}</span>
                    <MergeChip merge={x.merge} />
                  </span>
                  <span className="priority-score" title={t('today.score')}>
                    <CountUp value={Math.round(x.priority)} />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          <p className="footnote">{t('today.priority.how')}</p>
        </>
      )}
    </section>
  );
}
