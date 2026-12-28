import { typeName } from '../format.js';

// One square per raw record, strung together: the scattered records that became this profile.
export default function RecordStrip({ merged }) {
  const entries = Object.entries(merged);
  const total = entries.reduce((n, [, count]) => n + count, 0);
  if (!total) return null;
  return (
    <div className="strip">
      <p className="strip-title">
        {total} {total === 1 ? 'record' : 'records'} joined into this profile
      </p>
      <ul>
        {entries.map(([type, count]) => (
          <li key={type}>
            <span className="squares" aria-hidden="true">
              {Array.from({ length: Math.min(count, 12) }, (_, i) => (
                <i key={i} />
              ))}
            </span>
            <span>
              {count} {typeName(type, count)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
