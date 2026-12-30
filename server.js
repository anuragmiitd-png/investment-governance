// Investment Governance — standalone app server.
// Zero external dependencies: Node's built-in HTTP server + node:sqlite.
// Run: node server.js   (PORT env var optional, default 3000)
// Data: ./data/app.db (created on first run)

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname; // front-end files live beside server.js (flat layout)
const SERVED_FILES = new Set(['index.html', 'styles.css', 'app.js']);
const DATA_DIR = join(__dirname, 'data');
if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(join(DATA_DIR, 'app.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    sponsor TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Technology',
    ask REAL NOT NULL,
    discount_rate REAL NOT NULL DEFAULT 10,
    flows TEXT NOT NULL DEFAULT '[]',
    strategic_score INTEGER NOT NULL DEFAULT 3,
    risks TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    decision_note TEXT NOT NULL DEFAULT '',
    decided_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS actuals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL REFERENCES cases(id),
    year INTEGER NOT NULL,
    amount REAL NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// ---------- Finance math (mirrors the in-browser live calculations) ----------
export function npv(ask, flows, ratePct) {
  const r = ratePct / 100;
  return -ask + flows.reduce((s, f, i) => s + f / Math.pow(1 + r, i + 1), 0);
}
export function irr(ask, flows) {
  // Bisection on rate in [-0.9, 10]; returns percent or null if no sign change.
  const f = (r) => -ask + flows.reduce((s, x, i) => s + x / Math.pow(1 + r, i + 1), 0);
  let lo = -0.9, hi = 10;
  if (f(lo) * f(hi) > 0) return null;
  for (let n = 0; n < 200; n++) {
    const mid = (lo + hi) / 2;
    if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}
export function payback(ask, flows) {
  let cum = -ask;
  for (let i = 0; i < flows.length; i++) {
    const prev = cum;
    cum += flows[i];
    if (cum >= 0 && flows[i] > 0) return i + (0 - prev) / flows[i];
  }
  return null; // never pays back within the forecast horizon
}
function withMetrics(row) {
  const flows = JSON.parse(row.flows);
  return {
    ...row,
    flows,
    npv: npv(row.ask, flows, row.discount_rate),
    irr: irr(row.ask, flows),
    payback: payback(row.ask, flows),
  };
}

// ---------- HTTP helpers ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(body);
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

// ---------- API ----------
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const resource = parts[1];

  if (resource === 'cases' && req.method === 'GET' && !parts[2]) {
    const rows = db.prepare('SELECT * FROM cases ORDER BY created_at DESC').all();
    return sendJson(res, 200, rows.map(withMetrics));
  }
  if (resource === 'cases' && req.method === 'POST' && !parts[2]) {
    const b = await readBody(req);
    if (!b.title || !(Number(b.ask) > 0) || !Array.isArray(b.flows) || !b.flows.length)
      return sendJson(res, 400, { error: 'title, a positive ask, and at least one yearly cash flow are required' });
    const info = db.prepare(
      `INSERT INTO cases (title, sponsor, category, ask, discount_rate, flows, strategic_score, risks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(b.title, b.sponsor || '', b.category || 'Technology', Number(b.ask),
          Number(b.discount_rate ?? 10), JSON.stringify(b.flows.map(Number)),
          Number(b.strategic_score ?? 3), b.risks || '');
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, withMetrics(row));
  }
  if (resource === 'cases' && parts[2]) {
    const id = Number(parts[2]);
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
    if (!row) return sendJson(res, 404, { error: 'case not found' });

    if (req.method === 'GET' && !parts[3]) {
      const actuals = db.prepare('SELECT * FROM actuals WHERE case_id = ? ORDER BY year').all(id);
      return sendJson(res, 200, { ...withMetrics(row), actuals });
    }
    if (req.method === 'POST' && parts[3] === 'submit') {
      db.prepare(`UPDATE cases SET status = 'in_committee' WHERE id = ? AND status = 'draft'`).run(id);
      return sendJson(res, 200, withMetrics(db.prepare('SELECT * FROM cases WHERE id = ?').get(id)));
    }
    if (req.method === 'POST' && parts[3] === 'decide') {
      const b = await readBody(req);
      if (!['approved', 'rejected'].includes(b.decision))
        return sendJson(res, 400, { error: 'decision must be approved or rejected' });
      db.prepare(`UPDATE cases SET status = ?, decision_note = ?, decided_at = datetime('now') WHERE id = ?`)
        .run(b.decision, b.note || '', id);
      return sendJson(res, 200, withMetrics(db.prepare('SELECT * FROM cases WHERE id = ?').get(id)));
    }
    if (req.method === 'POST' && parts[3] === 'actuals') {
      const b = await readBody(req);
      if (!(Number(b.year) >= 1) || Number.isNaN(Number(b.amount)))
        return sendJson(res, 400, { error: 'year (>=1) and amount are required' });
      const info = db.prepare('INSERT INTO actuals (case_id, year, amount, note) VALUES (?, ?, ?, ?)')
        .run(id, Number(b.year), Number(b.amount), b.note || '');
      return sendJson(res, 201, db.prepare('SELECT * FROM actuals WHERE id = ?').get(info.lastInsertRowid));
    }
  }
  if (resource === 'summary' && req.method === 'GET') {
    const rows = db.prepare('SELECT * FROM cases').all().map(withMetrics);
    const approved = rows.filter(r => r.status === 'approved');
    const actualByCase = {};
    for (const a of db.prepare('SELECT * FROM actuals').all())
      actualByCase[a.case_id] = (actualByCase[a.case_id] || 0) + a.amount;
    const promised = approved.reduce((s, r) => s + r.flows.reduce((x, y) => x + y, 0), 0);
    const delivered = approved.reduce((s, r) => s + (actualByCase[r.id] || 0), 0);
    return sendJson(res, 200, {
      capitalRequested: rows.filter(r => r.status !== 'rejected').reduce((s, r) => s + r.ask, 0),
      pipelineNpv: rows.filter(r => r.status === 'in_committee' || r.status === 'draft').reduce((s, r) => s + r.npv, 0),
      capitalApproved: approved.reduce((s, r) => s + r.ask, 0),
      promised,
      delivered,
      counts: {
        draft: rows.filter(r => r.status === 'draft').length,
        inCommittee: rows.filter(r => r.status === 'in_committee').length,
        approved: approved.length,
        rejected: rows.filter(r => r.status === 'rejected').length,
      },
    });
  }
  return sendJson(res, 404, { error: 'not found' });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const filePath = join(PUBLIC_DIR, name);
    if (!SERVED_FILES.has(name) || !existsSync(filePath)) {
      res.writeHead(404); return res.end('Not found');
    }
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch (err) {
    sendJson(res, 500, { error: String(err && err.message || err) });
  }
});
server.listen(PORT, () => console.log(`Investment Governance running at http://localhost:${PORT}`));
