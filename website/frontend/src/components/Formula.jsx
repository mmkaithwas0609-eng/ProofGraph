import { useId, useState } from 'react';

// "Show the formula": the formula as written, then the same formula with this record's real values.
export default function Formula({ general, filled, children }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <section className={`formula ${open ? 'is-open' : ''}`}>
      <button type="button" className="formula-toggle" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
        <span aria-hidden="true" className="formula-sign">
          ƒ
        </span>
        {open ? 'Hide the formula' : 'Show the formula'}
      </button>
      <div id={panel} className="reveal" aria-hidden={!open}>
        <div className="reveal-inner">
          <div className="formula-body">
            <p className="formula-line">{general}</p>
            <p className="formula-caption">With the values on this page</p>
            <p className="formula-line filled">{filled}</p>
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
