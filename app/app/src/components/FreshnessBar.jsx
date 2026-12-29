export default function FreshnessBar({ source }) {
  const freshness = Math.max(0, Math.min(1, Number(source?.freshness ?? 0)));
  const age = source?.days_ago;
  const ageLabel = age == null ? 'Age unknown' : age < 1 ? 'Seen today' : `Seen ${Math.round(age)} days ago`;
  return (
    <div className="freshness-row">
      <div className="freshness-meta">
        <span>
          {source?.type || 'Source'} · {ageLabel}
        </span>
        <strong>{Math.round(freshness * 100)}%</strong>
      </div>
      <div
        className="freshness-track"
        role="progressbar"
        aria-label={`${source?.type || 'Source'} freshness`}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(freshness * 100)}
      >
        <span style={{ width: `${freshness * 100}%` }} />
      </div>
    </div>
  );
}
