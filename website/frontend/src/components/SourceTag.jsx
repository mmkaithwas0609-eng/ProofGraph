import { typeName } from '../format.js';

// Every kind of source keeps one colour everywhere: tags, graph nodes, threads, charts.
export const SOURCE_COLOR = {
  order: '#ff4655',
  enquiry: '#ff9142',
  gst: '#ffd166',
  udyam: '#ae7bff',
  session: '#ff86be',
  tender: '#e3a6ff',
  job: '#ffb99b',
  buyer: '#6fc7ff',
};
export const colorOf = (type) => SOURCE_COLOR[type] || '#a1a1aa';

export default function SourceTag({ type, count }) {
  return (
    <span className="source-tag" style={{ '--c': colorOf(type) }}>
      <i aria-hidden="true" />
      {count !== undefined && `${count} `}
      {typeName(type, count ?? 1)}
    </span>
  );
}
