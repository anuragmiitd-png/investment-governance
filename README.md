# Investment Governance — standalone app

Investment governance for finance teams at mid-size companies: standardised
business-case intake, NPV / IRR / payback scoring, investment-committee
approvals with decision notes on the record, and outcome tracking of approved
cases against their original forecast.

This is the standalone version of the Muse Space prototype of the same name.
It is a real codebase you own: no Muse account, hosting, or runtime required.

## Run it

Requires Node.js 22 or newer. No dependencies to install.

```bash
cd investment-governance-app
node server.js
```

Open http://localhost:3000 — set a different port with `PORT=8080 node server.js`.

Data is stored in `data/app.db` (SQLite, via Node's built-in `node:sqlite`).
Delete that file to reset the app to empty. Back it up to keep your cases.

## What it does

- **Overview** — capital requested, pipeline NPV, capital approved, and
  delivered-vs-promised across approved cases.
- **Cases** — every business case with status filters; detail view shows the
  full discounted cash-flow table, risks, and the committee's decision note.
- **New case** — intake form (ask, sponsor, category, yearly cash-flow
  assumptions, discount rate, strategic score, risks) with NPV, IRR and
  payback calculated live as you type.
- **Committee** — cases awaiting decision, ranked by NPV; approve or reject
  with a decision note that stays on the record.
- **Outcomes** — record actual results by year for approved cases; the app
  tracks delivered vs promised with a running variance.

## Structure

- `server.js` — zero-dependency Node server: static files, JSON API, SQLite.
- `index.html`, `styles.css`, `app.js` — the front end (vanilla HTML/CSS/JS, no build step), served by `server.js` from the same folder.
- `data/` — created at first run; holds `app.db`.

## Deploying it publicly (when ready)

Any host that runs Node works (a small VPS, Render, Railway, Fly.io, etc.):

1. Copy this folder to the host.
2. Run `node server.js` with `PORT` set to the host's port.
3. Put it behind HTTPS (the host's built-in TLS or a reverse proxy).

Not yet built — needed before charging real customers:

- User accounts / sign-in, and multi-tenant separation so each company's
  cases are invisible to other companies.
- Payments (e.g. Stripe) and a pricing tier model.
- Backups, monitoring, terms of service and a privacy policy.
- A security review; finance buyers will ask about SOC 2.

## Roadmap ideas

- Scenario comparison (base / upside / downside) per case.
- Post-investment review workflow at 6/12/24 months with scheduled prompts.
- CSV/Excel import of actuals from the finance system.
- Committee quorum and multi-approver rules; audit log of every change.
