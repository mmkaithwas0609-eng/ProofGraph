// How it works: the four rules behind every screen, with live numbers from the server.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import CountUp from '../fx/CountUp.jsx';

const FOR = [
  ['Same GSTIN', 9],
  ['Logged-in session with the same company email', 9],
  ['Exact same cleaned name', 8],
  ['Same PAN', 7],
  ['Same phone', 6],
  ['Very similar names (96%+)', 5],
  ['Same company email domain', 5],
  ['Similar names (90%+)', 3],
  ['Same contact person', 2],
  ['Same IP address', 2],
  ['Same PIN', 1.5],
  ['Same district', 1],
];
const AGAINST = [
  ['Different PANs: never merged', -12],
  ['Names clearly different', -4],
];
const SOURCES = [
  ['GST record', 0.97, 365],
  ['Order', 0.95, 180],
  ['Udyam registration', 0.85, 365],
  ['GeM tender', 0.75, 30],
  ['Enquiry', 0.7, 120],
  ['Job post', 0.6, 45],
  ['Website visit', 0.6, 7],
];
const ALERTS = [
  'A person said two rows are different, but they are still joined',
  'Two very different names in one customer',
  'Only a shared phone holds the customer together',
  'An uploaded row joined two customers',
  'Same name, two kinds of company (for example an LLP and a Pvt Ltd)',
  'The model learned from review answers doubts the merge',
];

const pct = (x) => `${(x * 100).toFixed(1)}%`;

export default function HowItWorks() {
  const [priority, setPriority] = useState(null);
  const [search, setSearch] = useState(null);
  const [metrics, setMetrics] = useState(null);
  useEffect(() => {
    api
      .priority(30)
      .then(setPriority)
      .catch(() => {});
    api
      .search('robotics')
      .then(setSearch)
      .catch(() => {});
    api
      .metrics()
      .then(setMetrics)
      .catch(() => {});
  }, []);

  return (
    <section className="how">
      <h1>How it works</h1>
      <p className="lede">Four rules sit behind every screen. The numbers below come from the running server.</p>

      <article className="how-block">
        <h2>1. Who to approach first</h2>
        <p className="formula">priority = 100 × (0.45 × importance + 0.40 × recency + 0.15 × stage)</p>
        <ul>
          <li>
            <b>Importance</b>: where the customer’s spend sits among all customers. New buyers with no orders use their live tenders, hiring
            and registered activity instead.
          </li>
          <li>
            <b>Recency</b>: 0.5<sup>days since last activity ÷ 30</sup>, so it halves every 30 days.
          </li>
          <li>
            <b>Stage</b>: tendering 1.0, evaluating 0.9, reorder due 0.7, active buyer 0.4, prospect 0.1.
          </li>
        </ul>
        <p className="how-live">
          {priority
            ? `The top ${priority.checked_first} customers are matched first: their merges were checked for false merges in ${priority.checked_ms} ms, before anyone else's.`
            : 'Loading live numbers…'}
        </p>
      </article>

      <article className="how-block">
        <h2>2. Finding a customer</h2>
        <p className="formula">score = 0.45 × keyword + 0.25 × meaning + 0.30 × spelling</p>
        <ul>
          <li>
            <b>Keyword</b>: BM25 over every field of every row; an exact GSTIN, PAN, phone or PIN counts as a full match.
          </li>
          <li>
            <b>Meaning</b>: names compared word by word in any order, ignoring Pvt, Ltd and M/s.
          </li>
          <li>
            <b>Spelling</b>: vectors of 3-letter pieces of the name, compared by cosine, so typos still match.
          </li>
        </ul>
        <p className="how-live">
          {search
            ? `All three run together in one pass, with no language model: “robotics” just took ${search.took_ms} ms.`
            : 'Loading live numbers…'}
        </p>
      </article>

      <article className="how-block">
        <h2>3. Joining rows into one customer</h2>
        <p className="formula">
          p = 1 ÷ (1 + e<sup>−(Σ clue weights − 6)</sup>); merge when p ≥ 0.90 and at least 2 points of evidence
        </p>
        <div className="how-tables">
          <table>
            <caption>Clues for</caption>
            <tbody>
              {FOR.map(([k, w]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="num">+{w}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table>
            <caption>Clues against</caption>
            <tbody>
              {AGAINST.map(([k, w]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="num bad">{w}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>Every customer page lists its merged rows in the order they joined, with the clue that joined each one.</p>
      </article>

      <article className="how-block">
        <h2>4. How sure each fact is</h2>
        <p className="formula">
          confidence = 1 − Π (1 − reliability × 0.5<sup>age ÷ half-life</sup>)
        </p>
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th className="num">Reliability</th>
              <th className="num">Half-life</th>
            </tr>
          </thead>
          <tbody>
            {SOURCES.map(([k, r, h]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="num">{r}</td>
                <td className="num">{h} days</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>Confirmed at 0.85 or more, Probable from 0.50, Unknown below that, Stale when every source is too old.</p>
      </article>

      <article className="how-block">
        <h2>5. Catching false merges</h2>
        <p>Every change to the data is checked against six rules; a hit reaches the website and every phone at once.</p>
        <ul>
          {ALERTS.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </article>

      {metrics?.proofgraph && (
        <article className="how-block">
          <h2>How well it matches</h2>
          <dl className="figures">
            <div>
              <dt>Same-company pairs found</dt>
              <dd>
                <CountUp value={metrics.proofgraph.match_rate * 100} decimals={1} suffix="%" />
              </dd>
            </div>
            <div>
              <dt>Wrong merges</dt>
              <dd>
                <CountUp value={metrics.proofgraph.false_merge_rate * 100} decimals={2} suffix="%" />
              </dd>
            </div>
          </dl>
          {metrics.naive && (
            <p className="how-live">Joining rows by name alone would merge wrongly {pct(metrics.naive.false_merge_rate)} of the time.</p>
          )}
        </article>
      )}
    </section>
  );
}
