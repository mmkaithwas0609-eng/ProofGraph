// Confidence shown the way Indian offices show proof: an ink stamp.
// Confirmed = green ink and a tick, Probable = amber and a half circle,
// Unknown = grey and a question mark, Stale = faded with a clock.
import { useT } from '../i18n.js';
import Icon from './Icon.jsx';

const ICON = { Confirmed: 'tick', Probable: 'half', Unknown: 'question', Stale: 'clock' };

export default function Badge({ state = 'Unknown', confidence, compact = false, large = false }) {
  const t = useT();
  const key = ['Confirmed', 'Probable', 'Unknown', 'Stale'].includes(state) ? state : 'Unknown';
  const pct = Number.isFinite(confidence) ? `${Math.round(confidence * 100)}%` : '';
  return (
    <span className={`badge stamp stamp-${key.toLowerCase()}${large ? ' stamp-large' : ''}`} title={t(`state.${key}.say`)}>
      <Icon name={ICON[key]} size={large ? 20 : 14} className="stamp-icon" />
      <span className="stamp-word">{t(`state.${key}`)}</span>
      {!compact && pct && <span className="stamp-pct">{pct}</span>}
    </span>
  );
}
