import { useState } from 'react';
import { api, usingMocks } from '../api.js';
import { FIELDS, guessMapping, parseCsv, SAMPLE_CSV } from '../lib/csv.js';
import { logActivity } from '../lib/store.js';

const MAX_BYTES = 10 * 1024 * 1024;
const STEPS = ['1. Choose file', '2. Map columns', '3. Import'];
const RECORD_TYPES = [
  ['order', 'Orders or invoices (Tally sales, customer ledgers)'],
  ['enquiry', 'Enquiries or leads (IndiaMART, website forms)'],
  ['gst', 'GST registration records'],
  ['udyam', 'Udyam registration records'],
];

export default function Import() {
  const [file, setFile] = useState(null);
  const [table, setTable] = useState(null);
  const [mapping, setMapping] = useState({});
  const [recordType, setRecordType] = useState('order');
  const [over, setOver] = useState(false);
  const [state, setState] = useState({ busy: false, message: '', failed: false, done: false });
  const demo = usingMocks();

  const fail = (message) => setState({ busy: false, message, failed: true, done: false });

  function load(name, text, raw) {
    const parsed = parseCsv(text);
    if (!parsed.header.length || !parsed.rows.length) return fail('That file has no header row with data under it.');
    setFile(raw || new File([text], name, { type: 'text/csv' }));
    setTable(parsed);
    setMapping(guessMapping(parsed.header));
    setState({ busy: false, message: '', failed: false, done: false });
    return true;
  }

  async function pick(chosen) {
    if (!chosen) return;
    setTable(null);
    if (chosen.size > MAX_BYTES) return fail('The file is larger than 10 MB.');
    if (!/\.(csv|tsv|txt)$/i.test(chosen.name)) {
      return fail('This screen reads CSV and TSV. Save Excel or Tally data as CSV first.');
    }
    return load(chosen.name, await chosen.text(), chosen);
  }

  async function send() {
    setState({ busy: true, message: '', failed: false, done: false });
    try {
      const reply = await api.importFile(file, mapping, recordType);
      const count = reply.data.imported;
      const skipped = reply.data.skipped ? ` ${reply.data.skipped} rows were skipped (no name or nothing to match on).` : '';
      logActivity('Import', `${count ?? 'Some'} rows`);
      setState({ busy: false, message: `Imported ${count ?? ''} rows.${skipped} Search to see them.`, failed: false, done: true });
    } catch (error) {
      fail(
        error.kind === 'notFound'
          ? 'The backend has no import endpoint yet (POST /api/v1/import). Nothing was imported.'
          : `${error.message} The import was not confirmed.`,
      );
    }
  }

  const step = state.done ? 3 : table ? 2 : 1;
  return (
    <div>
      <h1>Import data</h1>
      <p className="muted">Bring in Tally, IndiaMART or Excel exports saved as CSV.</p>
      <ol className="steps">
        {STEPS.map((label, i) => (
          <li key={label} className={i < step ? 'on' : ''}>
            {label}
          </li>
        ))}
      </ol>

      <div
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files[0]);
        }}
      >
        <h2>{table ? file.name : 'Drop a CSV file here'}</h2>
        <label>
          <span className="sr-only">Choose a file</span>
          <input type="file" accept=".csv,.tsv,.txt" onChange={(e) => pick(e.target.files[0])} />
        </label>
        <button type="button" className="btn btn-plain btn-small" onClick={() => load('sample.csv', SAMPLE_CSV)}>
          Try the sample file
        </button>
      </div>

      {state.message && (
        <p role={state.failed ? 'alert' : 'status'} className={state.failed ? 'field-error' : 'result'}>
          {state.message}
        </p>
      )}

      {table && (
        <>
          <h2 className="section-title">What kind of rows are these?</h2>
          <label className="record-type">
            Record type
            <select value={recordType} onChange={(e) => setRecordType(e.target.value)}>
              {RECORD_TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <h2 className="section-title">Match your columns</h2>
          <div className="mapping">
            {FIELDS.map(([key, label]) => (
              <label key={key}>
                {label}
                <select value={mapping[key]} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}>
                  <option value="">Not in this file</option>
                  {table.header.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <h2 className="section-title">
            Preview, first {Math.min(10, table.rows.length)} of {table.rows.length} rows
          </h2>
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  {table.header.map((h, i) => (
                    <th key={i}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.slice(0, 10).map((r, i) => (
                  <tr key={i}>
                    {table.header.map((_, j) => (
                      <td key={j}>{r[j]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!mapping.company_name && <p className="field-error">Pick the company name column to continue.</p>}
          {demo && <p className="notice">Demo mode: you can preview and map, but nothing is imported without the backend.</p>}
          <button type="button" className="btn" disabled={demo || state.busy || state.done || !mapping.company_name} onClick={send}>
            {state.busy ? 'Importing…' : `Import ${table.rows.length} rows`}
          </button>
        </>
      )}
    </div>
  );
}
