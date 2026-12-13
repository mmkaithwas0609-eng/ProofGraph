const MARKS = { Confirmed: '✓', Probable: '≈', Unknown: '?', Stale: '↺' };

// State is always written out, so it never depends on colour alone.
export default function StateBadge({ state }) {
  const known = Object.hasOwn(MARKS, state) ? state : 'Unknown';
  return (
    <span className={`badge badge-${known.toLowerCase()}`}>
      <span aria-hidden="true">{MARKS[known]}</span> {known}
    </span>
  );
}
