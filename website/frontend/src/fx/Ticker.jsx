import { colorOf } from '../components/SourceTag.jsx';

// A running tape of the accounts in the loaded data. Decorative: the same names are in Search.
export default function Ticker({ accounts }) {
  const some = accounts.slice(0, 34);
  return (
    <div className="ticker" aria-hidden="true">
      <div>
        {[0, 1].map((half) => (
          <ul key={half}>
            {some.map((a) => (
              <li key={a.account_id}>
                <span>
                  {a.types.slice(0, 8).map((t, i) => (
                    <i key={i} style={{ background: colorOf(t) }} />
                  ))}
                </span>
                {a.name}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
