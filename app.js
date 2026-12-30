// Investment Governance — front end (vanilla JS, talks to /api on the same origin)
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const money = (n) => (n == null || Number.isNaN(n)) ? '—' :
  (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const pct = (n) => (n == null || Number.isNaN(n)) ? '—' : n.toFixed(1) + '%';
const yrs = (n) => (n == null) ? 'beyond horizon' : n.toFixed(1) + ' yrs';
const STATUS_LABEL = { draft: 'Draft', in_committee: 'In committee', approved: 'Approved', rejected: 'Rejected' };

// Finance math — mirrors server.js
function npv(ask, flows, ratePct) { const r = ratePct / 100; return -ask + flows.reduce((s, f, i) => s + f / Math.pow(1 + r, i + 1), 0); }
function irr(ask, flows) {
  const f = (r) => -ask + flows.reduce((s, x, i) => s + x / Math.pow(1 + r, i + 1), 0);
  let lo = -0.9, hi = 10; if (f(lo) * f(hi) > 0) return null;
  for (let n = 0; n < 200; n++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; }
  return ((lo + hi) / 2) * 100;
}
function payback(ask, flows) {
  let cum = -ask;
  for (let i = 0; i < flows.length; i++) { const prev = cum; cum += flows[i]; if (cum >= 0 && flows[i] > 0) return i + (0 - prev) / flows[i]; }
  return null;
}

let casesCache = [];
let caseFilter = 'all';

async function api(path, opts) {
  const res = await fetch('/api' + path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function show(view) {
  $$('.view').forEach(v => v.classList.remove('active'));
  $('#view-' + view).classList.add('active');
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'overview') renderOverview();
  if (view === 'cases') renderCases();
  if (view === 'committee') renderCommittee();
  if (view === 'outcomes') renderOutcomes();
}

function caseRow(c) {
  const el = document.createElement('div');
  el.className = 'case-row';
  el.innerHTML = `
    <div class="top"><span class="case-title"></span><span class="status ${c.status}">${STATUS_LABEL[c.status]}</span></div>
    <div class="case-meta">${c.category} · Sponsor: ${c.sponsor || '—'} · Ask ${money(c.ask)} · Strategic ${c.strategic_score}/5</div>
    <div class="metrics">
      <span>NPV <b class="${c.npv >= 0 ? 'pos' : 'neg'}">${money(c.npv)}</b></span>
      <span>IRR <b>${pct(c.irr)}</b></span>
      <span>Payback <b>${yrs(c.payback)}</b></span>
    </div>`;
  $('.case-title', el).textContent = c.title;
  el.addEventListener('click', () => openDetail(c.id));
  return el;
}

async function refresh() {
  casesCache = await api('/cases');
  $('#nav-cases').textContent = casesCache.length || '';
  $('#nav-committee').textContent = casesCache.filter(c => c.status === 'in_committee').length || '';
}

async function renderOverview() {
  const s = await api('/summary');
  $('#ov-requested').textContent = money(s.capitalRequested);
  const npvEl = $('#ov-npv');
  npvEl.textContent = money(s.pipelineNpv);
  npvEl.className = 'card-value ' + (s.pipelineNpv >= 0 ? 'pos' : 'neg');
  $('#ov-approved').textContent = money(s.capitalApproved);
  $('#ov-delivered').textContent = money(s.delivered);
  $('#ov-delivered-sub').textContent = `of ${money(s.promised)} promised` +
    (s.promised > 0 ? ` (${Math.round(100 * s.delivered / s.promised)}%)` : '');
  $('#ov-counts').innerHTML = '';
  for (const [k, label] of [['draft', 'Draft'], ['inCommittee', 'In committee'], ['approved', 'Approved'], ['rejected', 'Rejected']]) {
    const chip = document.createElement('div');
    chip.className = 'count-chip';
    chip.textContent = `${label}: ${s.counts[k]}`;
    $('#ov-counts').appendChild(chip);
  }
  const latest = $('#ov-latest');
  latest.innerHTML = '';
  if (!casesCache.length) latest.innerHTML = '<div class="empty">No cases yet. Create the first business case to get started.</div>';
  casesCache.slice(0, 5).forEach(c => latest.appendChild(caseRow(c)));
}

function renderCases() {
  const list = $('#case-list');
  list.innerHTML = '';
  const rows = casesCache.filter(c => caseFilter === 'all' || c.status === caseFilter);
  if (!rows.length) list.innerHTML = '<div class="empty">No cases in this view.</div>';
  rows.forEach(c => list.appendChild(caseRow(c)));
}

async function openDetail(id) {
  const c = await api('/cases/' + id);
  show('detail');
  const r = c.discount_rate / 100;
  let cum = -c.ask;
  const rows = c.flows.map((f, i) => {
    const disc = f / Math.pow(1 + r, i + 1);
    const before = cum; cum += f;
    return `<tr><td>Year ${i + 1}</td><td>${money(f)}</td><td>${money(disc)}</td><td>${money(cum)}</td></tr>`;
  }).join('');
  const actualRows = (c.actuals || []).map(a =>
    `<tr><td>Year ${a.year}</td><td>${money(a.amount)}</td><td colspan="2">${a.note || ''}</td></tr>`).join('');
  $('#detail-body').innerHTML = `
    <div class="top" style="display:flex;justify-content:space-between;align-items:baseline;gap:12px">
      <h2 style="margin:8px 0"></h2><span class="status ${c.status}">${STATUS_LABEL[c.status]}</span>
    </div>
    <div class="case-meta">${c.category} · Sponsor: ${c.sponsor || '—'} · Ask ${money(c.ask)} · Discount rate ${c.discount_rate}% · Strategic score ${c.strategic_score}/5</div>
    <div class="metrics">
      <span>NPV <b class="${c.npv >= 0 ? 'pos' : 'neg'}">${money(c.npv)}</b></span>
      <span>IRR <b>${pct(c.irr)}</b></span>
      <span>Payback <b>${yrs(c.payback)}</b></span>
    </div>
    ${c.risks ? `<div class="note"><b>Risks &amp; assumptions:</b> <span id="d-risks"></span></div>` : ''}
    ${c.decision_note ? `<div class="note"><b>Committee decision note:</b> <span id="d-note"></span></div>` : ''}
    <h2>Forecast cash flows</h2>
    <table><tr><th>Period</th><th>Net benefit</th><th>Discounted</th><th>Cumulative</th></tr>
    <tr><td>Initial ask</td><td>${money(-c.ask)}</td><td>${money(-c.ask)}</td><td>${money(-c.ask)}</td></tr>
    ${rows}</table>
    ${c.actuals && c.actuals.length ? `<h2>Actuals recorded</h2><table><tr><th>Period</th><th>Actual</th><th colspan="2">Note</th></tr>${actualRows}</table>` : ''}
    <div class="decision-box" id="detail-actions"></div>`;
  $('#detail-body h2').textContent = c.title;
  if (c.risks) $('#d-risks').textContent = c.risks;
  if (c.decision_note) $('#d-note').textContent = c.decision_note;
  const actions = $('#detail-actions');
  if (c.status === 'draft') {
    const btn = document.createElement('button');
    btn.className = 'primary'; btn.textContent = 'Submit to committee';
    btn.addEventListener('click', async () => { await api(`/cases/${c.id}/submit`, { method: 'POST' }); await refresh(); openDetail(c.id); });
    actions.appendChild(btn);
  }
  if (c.status === 'in_committee') {
    actions.innerHTML = '<span class="muted">Awaiting a decision — decide it in the Committee view.</span>';
  }
  if (c.status === 'approved') {
    actions.innerHTML = '<span class="muted">Approved — record actual results in the Outcomes view.</span>';
  }
}

function renderCommittee() {
  const list = $('#committee-list');
  list.innerHTML = '';
  const rows = casesCache.filter(c => c.status === 'in_committee').sort((a, b) => b.npv - a.npv);
  if (!rows.length) list.innerHTML = '<div class="empty">Nothing awaiting a decision. Submit a draft case to bring it here.</div>';
  rows.forEach(c => {
    const wrap = document.createElement('div');
    wrap.appendChild(caseRow(c));
    const box = document.createElement('div');
    box.className = 'decision-box';
    box.innerHTML = `<input placeholder="Decision note (kept on the record)">
      <button class="approve">Approve</button><button class="reject">Reject</button>`;
    const note = $('input', box);
    $('.approve', box).addEventListener('click', async () => {
      await api(`/cases/${c.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'approved', note: note.value }) });
      await refresh(); renderCommittee();
    });
    $('.reject', box).addEventListener('click', async () => {
      await api(`/cases/${c.id}/decide`, { method: 'POST', body: JSON.stringify({ decision: 'rejected', note: note.value }) });
      await refresh(); renderCommittee();
    });
    wrap.appendChild(box);
    list.appendChild(wrap);
  });
}

async function renderOutcomes() {
  const list = $('#outcome-list');
  list.innerHTML = '';
  const approved = casesCache.filter(c => c.status === 'approved');
  if (!approved.length) list.innerHTML = '<div class="empty">No approved cases yet.</div>';
  for (const c of approved) {
    const full = await api('/cases/' + c.id);
    const promised = c.flows.reduce((s, f) => s + f, 0);
    const delivered = (full.actuals || []).reduce((s, a) => s + a.amount, 0);
    const variance = delivered - promised;
    const wrap = document.createElement('div');
    wrap.className = 'case-row'; wrap.style.cursor = 'default';
    wrap.innerHTML = `
      <div class="top"><span class="case-title"></span><span class="status approved">Approved</span></div>
      <div class="metrics">
        <span>Promised <b>${money(promised)}</b></span>
        <span>Delivered <b>${money(delivered)}</b></span>
        <span>Variance <b class="${variance >= 0 ? 'pos' : 'neg'}">${money(variance)}</b></span>
      </div>
      <form class="actual-form">
        <input name="year" type="number" min="1" placeholder="Year #" required style="width:90px">
        <input name="amount" type="number" step="any" placeholder="Actual $" required style="width:140px">
        <input name="note" placeholder="Note" style="flex:1;min-width:140px">
        <button class="primary" type="submit">Record actual</button>
      </form>`;
    $('.case-title', wrap).textContent = c.title;
    $('form', wrap).addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await api(`/cases/${c.id}/actuals`, { method: 'POST', body: JSON.stringify({ year: Number(fd.get('year')), amount: Number(fd.get('amount')), note: fd.get('note') }) });
      renderOutcomes();
    });
    list.appendChild(wrap);
  }
}

// New-case form: dynamic year rows + live scoring
function flowValues() {
  return $$('#flow-inputs input').map(i => Number(i.value) || 0);
}
function addFlowRow(value = '') {
  const rows = $$('#flow-inputs .flow-row').length;
  const row = document.createElement('div');
  row.className = 'flow-row';
  row.innerHTML = `<span>Year ${rows + 1}</span><input type="number" step="any" placeholder="0">`;
  $('input', row).value = value;
  $('input', row).addEventListener('input', liveScores);
  $('#flow-inputs').appendChild(row);
}
function liveScores() {
  const form = $('#case-form');
  const ask = Number(form.ask.value) || 0;
  const rate = Number(form.discount_rate.value) || 0;
  const flows = flowValues();
  $('#live-npv').textContent = ask > 0 ? money(npv(ask, flows, rate)) : '—';
  $('#live-irr').textContent = ask > 0 ? pct(irr(ask, flows)) : '—';
  $('#live-payback').textContent = ask > 0 ? yrs(payback(ask, flows)) : '—';
}

document.addEventListener('DOMContentLoaded', async () => {
  $$('.nav-btn').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));
  $$('.filter-btn').forEach(b => b.addEventListener('click', () => {
    caseFilter = b.dataset.filter;
    $$('.filter-btn').forEach(x => x.classList.toggle('active', x === b));
    renderCases();
  }));
  $('#new-case-btn').addEventListener('click', () => show('new'));
  $('#cancel-new').addEventListener('click', () => show('cases'));
  $('#detail-back').addEventListener('click', () => show('cases'));
  $('#add-year').addEventListener('click', () => addFlowRow());
  ['ask', 'discount_rate'].forEach(n => $('#case-form')[n].addEventListener('input', liveScores));
  addFlowRow(40000); addFlowRow(50000); addFlowRow(60000);
  liveScores();
  $('#case-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const body = {
      title: form.title.value, sponsor: form.sponsor.value, category: form.category.value,
      ask: Number(form.ask.value), discount_rate: Number(form.discount_rate.value),
      strategic_score: Number(form.strategic_score.value), risks: form.risks.value,
      flows: flowValues(),
    };
    const created = await api('/cases', { method: 'POST', body: JSON.stringify(body) });
    await refresh();
    openDetail(created.id);
  });
  await refresh();
  show('overview');
});
