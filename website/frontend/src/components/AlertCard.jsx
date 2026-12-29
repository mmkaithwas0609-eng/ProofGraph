// A2 - one suspected false merge: why, how strong the link is, the two records side by side, Split or Keep.
import { useState } from 'react';
import { useT } from '../i18n.js';

const FIELDS = [
  ['name', 'Name'],
  ['phone', 'Phone'],
  ['gstin', 'GSTIN'],
  ['pin', 'PIN'],
];
const TYPE = { gst: 'GST', udyam: 'Udyam', order: 'Order', enquiry: 'Enquiry', session: 'Web visit', tender: 'Tender', job: 'Job post' };

function Record({ record }) {
  const shown = FIELDS.filter(([key]) => record[key]);
  return (
    <div className="alert-record">
      <p className="alert-record-type">{[TYPE[record.type] || record.type, record.record_id].filter(Boolean).join(' · ')}</p>
      {shown.map(([key, label]) => (
        <p key={key}>
          <small>{label}</small> <span className="id">{record[key]}</span>
        </p>
      ))}
      {record.more > 0 && (
        <p className="alert-record-more">
          + {record.more} more record{record.more === 1 ? '' : 's'}
        </p>
      )}
    </div>
  );
}

export default function AlertCard({ alert, onResolve }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const pct = `${Math.round((alert.probability ?? 0) * 100)}%`;
  const records = alert.records?.length ? alert.records : (alert.record_ids || []).map((id) => ({ record_id: id }));

  async function act(action) {
    setBusy(true);
    const ok = await onResolve(alert.id, action);
    if (!ok) setBusy(false);
  }

  return (
    <article className={`alert-card sev-${alert.severity}`} id={alert.id} aria-labelledby={`${alert.id}-name`}>
      <header>
        <h2 id={`${alert.id}-name`}>{alert.account_name || alert.account_id}</h2>
        <span className="sev">
          <span aria-hidden="true">{alert.severity === 'high' ? '▲' : '●'}</span> {t(`alerts.severity.${alert.severity}`)}
        </span>
      </header>
      {alert.title && <p className="alert-title">{alert.title}</p>}
      <p className="reason">{alert.reason}</p>
      <div className="strength" aria-label={t('alerts.sure', { pct })}>
        <span>{t('alerts.sure', { pct })}</span>
        <span className="strength-bar">
          <span style={{ width: pct }} />
        </span>
      </div>
      <div className="alert-records">
        {records.map((r) => (
          <Record key={r.record_id} record={r} />
        ))}
      </div>
      <div className="alert-actions">
        <button
          type="button"
          className={`btn ${alert.suggested_action === 'split' ? '' : 'btn-plain'}`}
          disabled={busy}
          onClick={() => act('split')}
        >
          {t('alerts.split')}
        </button>
        <button
          type="button"
          className={`btn ${alert.suggested_action === 'keep' ? '' : 'btn-plain'}`}
          disabled={busy}
          onClick={() => act('keep')}
        >
          {t('alerts.keep')}
        </button>
      </div>
    </article>
  );
}
