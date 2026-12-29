// Upload: add customer data from the phone or the laptop.
//   1. Demo data: one tap uploads a sample file, or puts the starting data back.
//   2. Your own file: preview, match the columns, pick the row type, import.
// Every upload is cleaned and matched to existing customers by the backend (docs/IMPORT.md);
// any doubtful match shows up as a false-merge alert and in the Review queue.
import '../upload.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useT } from '../i18n.js';
import { useSettings } from '../settings.js';
import UploadAnalysis from '../components/UploadAnalysis.jsx';

const FIELDS = ['company_name', 'gstin', 'pan', 'phone', 'email', 'pin', 'district', 'state', 'product', 'interaction_date'];
const TYPES = ['order', 'enquiry', 'gst', 'udyam', 'tender'];
const SAMPLES = [
  { file: 'live_demo_orders.csv', label: 'upload.sample.alerts', type: 'text/csv', recordType: 'order' },
  { file: 'tally_ledgers.xml', label: 'upload.sample.tally', type: 'application/xml' },
  { file: 'tally_sales_register.csv', label: 'upload.sample.sales', type: 'text/csv' },
  { file: 'indiamart_leads.csv', label: 'upload.sample.indiamart', type: 'text/csv' },
  {
    file: 'customers.xlsx',
    label: 'upload.sample.excel',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    recordType: 'gst',
  },
];
const FORMAT = { csv: 'CSV', excel: 'Excel', tally_xml: 'Tally XML' };

// The server may suggest several columns for one field (first non-empty wins); the screen shows the first.
const firstHeader = (value) => (Array.isArray(value) ? value[0] : value) || '';

export async function sampleFile(sample, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(`/samples/${sample.file}`);
  if (!response.ok) throw new Error(`sample file missing (${response.status})`);
  return new File([await response.blob()], sample.file, { type: sample.type });
}

export default function Upload({ embedded = false }) {
  const t = useT();
  const { demoData } = useSettings();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [recordType, setRecordType] = useState('order');
  const [debtorsOnly, setDebtorsOnly] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [viewing, setViewing] = useState(null);

  const loadHistory = useCallback(() => {
    api
      .imports()
      .then((list) => setHistory(Array.isArray(list) ? list.slice(0, 5) : []))
      .catch(() => setHistory([]));
  }, []);
  useEffect(() => {
    if (!demoData) loadHistory();
  }, [demoData, loadHistory]);

  function reset() {
    setViewing(null);
    setFile(null);
    setPreview(null);
    setMapping({});
    setResult(null);
    setError('');
    if (input.current) input.current.value = '';
  }

  async function readFile(chosen) {
    reset();
    if (!chosen) return;
    setFile(chosen);
    setBusy(t('upload.reading'));
    try {
      const p = await api.importPreview(chosen);
      setPreview(p);
      setMapping(Object.fromEntries(FIELDS.map((f) => [f, firstHeader(p.suggested_mapping?.[f])])));
      setRecordType(p.suggested_record_type || 'order');
    } catch (e) {
      setError(t('upload.failed', { reason: e.message }));
    } finally {
      setBusy('');
    }
  }

  async function runImport(chosenFile, chosenMapping, chosenType, isTally) {
    setBusy(t('upload.importing'));
    setError('');
    try {
      const out = await api.importFile(chosenFile, chosenMapping, chosenType, isTally && debtorsOnly ? 'Sundry Debtors' : '');
      setResult(out);
      setPreview(null);
      loadHistory();
    } catch (e) {
      setError(t('upload.failed', { reason: e.message }));
    } finally {
      setBusy('');
    }
  }

  async function uploadSample(sample) {
    reset();
    setBusy(t('upload.importing'));
    try {
      const f = await sampleFile(sample);
      setFile(f);
      await runImport(f, null, sample.recordType, sample.file.endsWith('.xml'));
    } catch (e) {
      setError(t('upload.failed', { reason: e.message }));
      setBusy('');
    }
  }

  async function startFresh() {
    setConfirmReset(false);
    reset();
    setBusy(t('upload.reset.working'));
    try {
      const out = await api.resetDemo();
      setResult({ reset: out });
      loadHistory();
    } catch (e) {
      setError(t('upload.failed', { reason: e.message }));
    } finally {
      setBusy('');
    }
  }

  if (demoData) {
    return (
      <section className="upload" id={embedded ? 'upload' : undefined}>
        {embedded ? <h2 className="upload-title">{t('upload.title')}</h2> : <h1>{t('upload.title')}</h1>}
        <p className="notice">{t('upload.needsServer')}</p>
        <Link to="/settings" className="btn">
          {t('tab.settings')}
        </Link>
      </section>
    );
  }

  const columns = preview?.headers || [];
  const sampleRows = (preview?.sample || []).slice(0, 5);
  const shownColumns = columns.slice(0, 5);

  return (
    <section className="upload" id={embedded ? 'upload' : undefined}>
      {embedded ? <h2 className="upload-title">{t('upload.title')}</h2> : <h1>{t('upload.title')}</h1>}
      <p className="muted">{t('upload.intro')}</p>

      {busy && (
        <p className="upload-busy" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" /> {busy}
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {result?.reset && (
        <div className="upload-result" role="status">
          <strong>
            {t('upload.reset.done', { records: result.reset.records, accounts: result.reset.accounts, alerts: result.reset.alerts ?? 0 })}
          </strong>
          <div className="row">
            <Link to="/" className="btn">
              {t('tab.today')}
            </Link>
          </div>
        </div>
      )}

      {result && !result.reset && (
        <div className="upload-result" role="status">
          <strong className="upload-result-big">{t('upload.done', { added: result.rows_added })}</strong>
          <span>{t('upload.done.detail', { skipped: result.rows_skipped, accounts: result.accounts_after })}</span>
          <small>
            {result.file_name} · {FORMAT[result.format] || result.format} · {result.import_id}
          </small>
          {result.skipped?.length > 0 && (
            <details>
              <summary>{t('upload.skippedWhy')}</summary>
              <ul>
                {result.skipped.slice(0, 8).map((s) => (
                  <li key={`${s.line}-${s.reason}`}>
                    {t('upload.line', { line: s.line })}: {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="row">
            <button type="button" className="btn btn-plain" onClick={reset}>
              {t('upload.another')}
            </button>
          </div>
        </div>
      )}
      {result?.import_id && <UploadAnalysis importId={result.import_id} />}
      {!result && viewing && (
        <>
          <button type="button" className="btn btn-plain" onClick={() => setViewing(null)}>
            {t('analysis.close')}
          </button>
          <UploadAnalysis importId={viewing} />
        </>
      )}

      {!preview && !result && (
        <>
          <h2 className="upload-h2">{t('upload.demo')}</h2>
          <p className="muted">{t('upload.demo.help')}</p>
          <div className="sample-grid">
            {SAMPLES.map((s) => (
              <button key={s.file} type="button" className="sample-button" disabled={Boolean(busy)} onClick={() => uploadSample(s)}>
                {t(s.label)}
              </button>
            ))}
          </div>
          {!confirmReset ? (
            <button
              type="button"
              className="btn btn-plain btn-wide reset-button"
              disabled={Boolean(busy)}
              onClick={() => setConfirmReset(true)}
            >
              {t('upload.reset')}
            </button>
          ) : (
            <div className="reset-confirm" role="alertdialog" aria-label={t('upload.reset.confirm')}>
              <p>
                <strong>{t('upload.reset.confirm')}</strong>
              </p>
              <small>{t('upload.reset.help')}</small>
              <div className="row">
                <button type="button" className="btn" onClick={startFresh}>
                  {t('upload.reset.yes')}
                </button>
                <button type="button" className="btn btn-plain" onClick={() => setConfirmReset(false)}>
                  {t('upload.reset.no')}
                </button>
              </div>
            </div>
          )}

          <h2 className="upload-h2">{t('upload.own')}</h2>
          <label className="file-drop">
            <span>{t('upload.choose')}</span>
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx,.xml,text/csv,application/xml,text/xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={Boolean(busy)}
              onChange={(e) => readFile(e.target.files?.[0])}
            />
          </label>
        </>
      )}

      {preview && (
        <div className="upload-preview">
          <p className="upload-found">
            <strong>{file?.name}</strong> ·{' '}
            {t('upload.found', { rows: preview.rows_total, format: FORMAT[preview.format] || preview.format })}
          </p>

          <h2 className="upload-h2">{t('upload.type')}</h2>
          <select
            className="upload-select"
            value={recordType}
            onChange={(e) => setRecordType(e.target.value)}
            aria-label={t('upload.type')}
          >
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`rtype.${type}`)}
              </option>
            ))}
          </select>
          {preview.format === 'tally_xml' && (
            <label className="toggle">
              <input type="checkbox" checked={debtorsOnly} onChange={(e) => setDebtorsOnly(e.target.checked)} />
              <span>{t('upload.debtorsOnly')}</span>
            </label>
          )}

          <h2 className="upload-h2">{t('upload.columns')}</h2>
          <div className="mapping">
            {FIELDS.map((field) => (
              <label key={field} className="mapping-row">
                <span>{t(`field.${field}`)}</span>
                <select value={mapping[field] || ''} onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}>
                  <option value="">{t('upload.notInFile')}</option>
                  {columns.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          {sampleRows.length > 0 && (
            <>
              <h2 className="upload-h2">{t('upload.preview')}</h2>
              <div className="sample-table" role="region" aria-label={t('upload.preview')} tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      {shownColumns.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sampleRows.map((row, i) => (
                      <tr key={i}>
                        {shownColumns.map((h) => (
                          <td key={h}>{row[h] ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="row upload-actions">
            <button
              type="button"
              className="btn"
              disabled={Boolean(busy) || !mapping.company_name}
              onClick={() => runImport(file, mapping, recordType, preview.format === 'tally_xml')}
            >
              {t('upload.import', { rows: preview.rows_total })}
            </button>
            <button type="button" className="btn btn-plain" onClick={reset}>
              {t('upload.reset.no')}
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && !preview && (
        <>
          <h2 className="upload-h2">{t('upload.history')}</h2>
          <ul className="upload-history">
            {history.map((h) => (
              <li key={h.import_id}>
                <button
                  type="button"
                  className="history-open"
                  onClick={() => setViewing(h.import_id)}
                  aria-pressed={viewing === h.import_id}
                >
                  <strong>{h.file_name || h.import_id}</strong>
                  <span>{t('upload.history.row', { added: h.rows_added, skipped: h.rows_skipped })}</span>
                  <small>{t('analysis.open')}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
