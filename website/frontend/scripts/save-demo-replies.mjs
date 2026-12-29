/* global process, fetch, URL, console */

// Rebuilds src/mocks/explain.json, the saved replies shown when the backend is down.
// Start the backend with DATASET=demo600 on a fresh database, then: node scripts/save-demo-replies.mjs
import { writeFileSync } from 'node:fs';

const API = `${process.env.API_URL || 'http://localhost:8000'}/api/v1`;
const get = async (path) => {
  const response = await fetch(API + path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};
const out = { pipeline: await get('/pipeline'), presets: await get('/explain/presets'), network: await get('/network') };
const accounts = new Set([out.pipeline.example.account_id]);
for (const p of out.presets) out[`pair:${p.a}|${p.b}`] = await get(`/explain/pair?a=${p.a}&b=${p.b}`);
out.pair = out[`pair:${out.presets[0].a}|${out.presets[0].b}`];
out.records = await get('/explain/records?q=nil');
out.alerts = await get('/alerts');
for (const a of out.alerts.alerts) accounts.add(a.account_id);
for (const id of accounts) {
  out[`graph:${id}`] = await get(`/graph/${id}`);
  out[`fact:${id}:`] = await get(`/explain/fact?account_id=${id}`);
}
out.graph = out[`graph:${out.pipeline.example.account_id}`];
out.fact = out[`fact:${out.pipeline.example.account_id}:`];
for (const by of ['district', 'build', 'stage', 'source']) out[`segments:${by}`] = await get(`/segments?by=${by}`);
out.samples = await get('/upload/samples');
const run = await fetch(`${API}/simulate`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ companies: 12, seed: 7 }),
});
out.simulate = await run.json();
writeFileSync(new URL('../src/mocks/explain.json', import.meta.url), JSON.stringify(out));
console.log(`Saved ${Object.keys(out).length} replies.`);
