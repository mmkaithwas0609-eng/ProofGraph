// The result of the priority merge check, as a small chip. Shared by the app and the website.
import { Link } from 'react-router-dom';
import { useT } from '../i18n.js';

export default function MergeChip({ merge }) {
  const t = useT();
  if (!merge) return null;
  const label =
    merge.state === 'false_merge'
      ? t('merge.false')
      : merge.state === 'check'
        ? t('merge.check')
        : merge.rows > 1
          ? t('merge.safe', { n: merge.rows })
          : t('merge.single');
  const chip = <span className={`merge-chip merge-${merge.state}`}>{label}</span>;
  return merge.alert_id ? (
    <Link to={`/alerts#${merge.alert_id}`} className="merge-chip-link" onClick={(e) => e.stopPropagation()}>
      {chip}
    </Link>
  ) : (
    chip
  );
}
