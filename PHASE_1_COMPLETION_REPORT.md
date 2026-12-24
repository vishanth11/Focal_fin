# Healthcare policy Phase 1 implementation report

> Historical phase report. The [final verified status](ACADX_FINAL_COMPLETION_REPORT.md) supersedes older live-source and test-count statements below.

## Repository audit

The supplied brief calls this project AcadX, but the documented runnable checkout is FOCAL. Its canonical backend is `backend/backend` (Express, Mongoose, MongoDB, JWT admin authentication), and its frontend is `frontend` (React, Vite, Tailwind). The separate `FOCAL_AcadShield_Integration` tree is a copy and is not the app described by the root README. Existing PDF handling and policy AI extraction were absent. No SQL migrations exist: Mongoose creates the added collections and indexes without modifying existing collections.

## Implemented

- New healthcare collections for payers, sources, policies, immutable versions, original documents, segments, jobs, extractions, facts, evidence and reviews. These use the existing MongoDB connection.
- Admin authenticated `/api/healthcare-policies` API for payer/source registration, source ingestion, listing, versions, original documents, extraction and reviews. List endpoints use bounded pagination.
- Public URL retrieval with HTTP(S) validation, DNS address checks, robots.txt checks, timeouts, byte limits, no redirects and an identifying user agent. A listing source discovers same-host PDF/HTML links, up to `POLICY_DISCOVERY_LIMIT`, and registers them for later ingestion.
- PDF text parsing with page references and HTML parsing with section headings. Empty or unreadable text is marked for review. Original bytes remain in MongoDB. SHA-256 controls version creation; unchanged bytes do not create a new version.
- Deterministic extraction of explicit prior authorization statements and labelled CPT/HCPCS and ICD-10 code references. Each fact has an exact text excerpt and source segment. Reviewers can accept, reject or correct a fact.
- Admin page at `/admin/healthcare-policies` with source registration, ingestion, policy library, version history, facts, evidence and review actions.

## Setup

In separate PowerShell terminals:

```powershell
cd C:\Users\Varun\Desktop\Focal_fin\backend\backend
npm install
# Configure MONGODB_URI, JWT_SECRET and ADMIN_PASSWORD in .env as in .env.example
npm run dev
```

```powershell
cd C:\Users\Varun\Desktop\Focal_fin\frontend
npm install
npm run dev
```

Sign in at `/admin/login`, then open `/admin/healthcare-policies`. Register one of the five named payers, register a public policy URL, run ingestion and then extract its current version.

Optional backend environment variables: `POLICY_MAX_BYTES` (default 15000000), `POLICY_TIMEOUT_MS` (default 12000), `POLICY_DISCOVERY_LIMIT` (default 20). Rule extraction is the only implemented provider. No paid model key is required.

## API summary

All routes below are prefixed by `/api/healthcare-policies` and require the existing admin Bearer JWT. Responses use `{success,data}`.

| Operation | Route |
| --- | --- |
| Stats | `GET /stats` |
| Payers | `GET /payers`, `POST /payers`, `GET /payers/:id` |
| Sources | `GET /sources`, `POST /sources`, `PATCH /sources/:id` |
| Ingestion | `POST /sources/:id/ingest`, `POST /payers/:id/ingest`, `GET /jobs`, `GET /jobs/:id` |
| Policies | `GET /policies`, `GET /policies/:id`, `GET /policies/:id/versions` |
| Versions | `GET /versions/:id`, `GET /versions/:id/document` |
| Extraction | `POST /versions/:id/extract`, `GET /versions/:id/extraction`, `GET /facts/:id` |
| Review | `GET /reviews`, `POST /facts/:id/review` with `action` of `ACCEPT`, `REJECT` or `CORRECT` |

## Acceptance checklist

| # | Result | Notes |
| --- | --- | --- |
| 1 | PASS | Admin can register payer and URL. |
| 2 | PASS | PDF/HTML retrieval implemented; no live payer retrieval verified. |
| 3 | PASS | Original bytes stored in MongoDB. |
| 4 | PASS | SHA-256 stored. |
| 5 | FAIL | Core metadata stored, but publication/effective dates are not parsed. |
| 6 | PASS | PDF pages and HTML section headings stored. |
| 7 | FAIL | Rule extraction works for a subset; configurable LLM extraction is not implemented. |
| 8 | PASS | Implemented rule facts carry evidence. |
| 9 | FAIL | Rule facts have a basic confidence and status; multi-indicator scoring is absent. |
| 10 | PASS | Rules only emit facts matched to source text. |
| 11 | PASS | Same hash skips version creation. |
| 12 | PASS | Changed hash creates another version. |
| 13 | PASS | Previous versions remain stored and available. |
| 14 | PASS | Admin can inspect, accept, reject and correct facts. |
| 15 | PASS | Admin page shows policies, facts, evidence and versions. |
| 16 | FAIL | Existing tests pass; full workflow and frontend interaction coverage is incomplete. |
| 17 | PASS | Existing routes and data models are unchanged; existing backend tests pass. |

## Limitations and remaining work

This is a partial Phase 1 implementation, not a completed operational payer integration. No live payer URLs were tested or seeded, so no payer is claimed as integrated. Website terms still require manual assessment. Manual file upload, OCR, tables, date extraction, broad clinical and payment facts, LLM provider adapters, empirically calibrated confidence, contradiction detection, robust background jobs, full API validation, frontend review correction input, and end-to-end tests remain. The current ingestion request runs synchronously. The document is stored in MongoDB, so the byte limit must remain below MongoDB's 16 MB document limit. DNS checks and redirects reduce request risk, but DNS rebinding protections need hardening before untrusted users may register arbitrary URLs.

## Verification performed

- `cd backend/backend; npm test -- --runInBand`: 8 suites, 76 tests passed.
- `cd frontend; npm run build`: passed. Vite reports a bundle size warning.
- No MongoDB-backed or live payer end-to-end run was performed.
