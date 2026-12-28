// Reads CSV or TSV text, including quoted fields with commas, quotes and line breaks.
export function parseCsv(text) {
  const clean = String(text).replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0];
  const sep = firstLine.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header = [], ...body] = rows.filter((r) => r.some((v) => v.trim() !== ''));
  return { header: header.map((h) => h.trim()), rows: body };
}

export const FIELDS = [
  ['company_name', 'Company name', /company|party|ledger|buyer|sender.?company|name/i],
  ['gstin', 'GSTIN', /gst/i],
  ['phone', 'Phone', /phone|mobile|contact.?no/i],
  ['email', 'Email', /e-?mail/i],
  ['pin', 'PIN code', /\bpin|postal|zip/i],
  ['product', 'Product', /product|item|stock/i],
  ['interaction_date', 'Date', /date/i],
];

export function guessMapping(header) {
  const used = new Set();
  return Object.fromEntries(
    FIELDS.map(([key, , pattern]) => {
      const hit = header.find((h) => !used.has(h) && pattern.test(h));
      if (hit) used.add(hit);
      return [key, hit || ''];
    }),
  );
}

export const SAMPLE_CSV = `Party Name,GSTIN,Mobile,Email,Pincode,Item,Date
M/s Acme Robotics,29AAACA1234B1Z5,98450 12345,,560058,"Frame, carbon",2026-12-01
Acme Robotics Pvt Ltd,,9845012345,rahul@acmerobotics.in,560058,BLDC motor,2026-12-07
Utkarsh Additive,,9463635296,,560073,Hotend,2026-12-16
`;
