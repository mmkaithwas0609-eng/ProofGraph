import { useEffect, useId, useState } from 'react';
import { api } from '../api.js';

// Type a company name, GSTIN or PIN; pick one. Used by the Graph, Confidence and Pipeline pages.
export default function AccountPicker({ value, onPick, label = 'Company' }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState([]);
  const [searched, setSearched] = useState('');
  const list = useId();

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) {
      setFound([]);
      setSearched('');
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.search(q, { signal: controller.signal }).then(
        ({ data }) => {
          setFound(data.results.slice(0, 7));
          setSearched(q);
        },
        () => {},
      );
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);

  function pick(account) {
    onPick(account.account_id, account.name);
    setText('');
    setOpen(false);
  }

  return (
    <div className="picker" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <label>
        <span>{label}</span>
        <input
          type="search"
          role="combobox"
          aria-expanded={open && found.length > 0}
          aria-controls={list}
          autoComplete="off"
          value={text}
          placeholder={value || 'Search by name, GSTIN or PIN'}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && found.length) {
              e.preventDefault();
              pick(found[0]);
            }
          }}
        />
      </label>
      {open && text.trim().length >= 2 && (
        <ul id={list} className="picker-list">
          {found.map((a) => (
            <li key={a.account_id}>
              <button type="button" onClick={() => pick(a)}>
                <strong>{a.name}</strong>
                <span>{[a.district, `${a.records} records`].filter(Boolean).join(', ')}</span>
              </button>
            </li>
          ))}
          {found.length === 0 && searched === text.trim() && <li className="picker-none">No company matches “{searched}”.</li>}
        </ul>
      )}
    </div>
  );
}
