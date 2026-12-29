const COMING = [
  ['Offline briefs', 'Save today’s accounts to the phone and read them with no signal.'],
  ['More spoken languages', 'The brief speaks English and Hindi today. Kannada and Tamil come next.'],
  ['Natural-language search', 'Ask “drone makers in Pune who stopped ordering” instead of filtering.'],
  ['Live connectors', 'CRM and ERP records, and real GST, GeM and Udyam feeds, flowing in on their own.'],
  ['Production platform', 'Sign-in with Keycloak, a personal-data vault, Kubernetes and automatic retraining.'],
];

export default function Roadmap() {
  return (
    <div>
      <h1>Roadmap</h1>
      <p className="muted">None of these work yet. They are what we build for the finale.</p>
      <ul className="cards">
        {COMING.map(([title, text]) => (
          <li key={title} className="card soon">
            <p className="soon-label">Coming in the finale build</p>
            <h2>{title}</h2>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
