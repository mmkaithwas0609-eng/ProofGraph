import { useEffect, useState } from 'react';
import { motionOK } from '../motion.js';

// The pitch in one picture: five records that look like five strangers are one company.
const RECORDS = [
  ['Order', 'ACME ROBOTICS PVT LTD'],
  ['Enquiry', 'M/s Acme Robotics'],
  ['Web session', 'rahul@acmerobotics.in'],
  ['GST record', '29AAACA1234B1Z5'],
  ['Udyam record', 'Acme Robotics (P) Ltd'],
];

export default function Converge() {
  const [joined, setJoined] = useState(() => !motionOK());

  useEffect(() => {
    if (!motionOK()) return undefined;
    const timer = setTimeout(() => setJoined(true), 2200);
    return () => clearTimeout(timer);
  }, []);

  return (
    <figure className={`converge ${joined ? 'is-joined' : ''}`}>
      <div className="stage-area">
        <ul aria-hidden={joined}>
          {RECORDS.map(([type, value], i) => (
            <li key={type} className={`shard shard-${i + 1}`}>
              <small>{type}</small>
              {value}
            </li>
          ))}
        </ul>
        <div className="profile-card" aria-hidden={!joined}>
          <span className="tick">✓</span>
          <strong>Acme Robotics Private Limited</strong>
          <span>One customer, 5 records, every fact traceable</span>
        </div>
      </div>
      <figcaption>
        <span>Illustration with made-up records</span>
        <button type="button" className="btn btn-glass" onClick={() => setJoined(!joined)}>
          {joined ? 'Show the 5 records' : 'Join them'}
        </button>
      </figcaption>
    </figure>
  );
}
