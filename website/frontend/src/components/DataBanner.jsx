import { usingMocks } from '../api.js';
import { chooseDataset, useDataset } from '../lib/dataset.js';

const TEXT = {
  real: [
    'Real public data',
    'Companies from the Udyam register and drone bids read from GeM on 29 December 2026. These sources hold no orders, GSTINs or phone numbers, so none are shown.',
  ],
  synthetic: ['Synthetic test data', 'Invented companies with a known answer key, used to measure accuracy.'],
  saved: ['Saved synthetic data', 'The backend is not answering, so this page shows its built-in copy. Changes are turned off.'],
};

// One line on every screen that says whose data this is, with a switch.
export default function DataBanner() {
  const { used, reason } = useDataset();
  const kind = usingMocks() ? 'saved' : used;
  if (!kind) return null;
  const [title, text] = TEXT[kind];
  const problem = kind === 'synthetic' && reason;
  return (
    <div className={`data-banner is-${kind} ${problem ? 'is-problem' : ''}`} role="status">
      <p>
        <strong>{title}.</strong> {problem ? `${reason} Showing synthetic test data instead.` : text}
      </p>
      {kind !== 'saved' && (
        <button
          type="button"
          className="btn btn-small btn-plain"
          onClick={() => chooseDataset(kind === 'real' || problem ? (problem ? 'real' : 'synthetic') : 'real')}
        >
          {kind === 'real' ? 'Use test data' : problem ? 'Try real data again' : 'Use real data'}
        </button>
      )}
    </div>
  );
}
