# Healthcare policy Phase 3 implementation report

## Status and architecture

> Historical phase report. The [final verified status](ACADX_FINAL_COMPLETION_REPORT.md) supersedes older live-source and test-count statements below.

Phase 3 is **partially implemented**. The documented runnable app in this checkout is FOCAL, although the supplied brief calls it AcadX. Its Express/Mongoose backend and React/Vite frontend now host three connected healthcare modules: Phase 1 policy storage, Phase 2 normalization, and the Phase 3 dashboard and operations layer. Mongoose adds collections and indexes without changing existing collections. Existing admin JWT authorization protects the new APIs.

The dashboard consumes actual MongoDB records. There are no seeded payer decisions, fabricated comparisons, demo scores, or fake source citations. With an empty database, it shows zero counts and unavailable accuracy.

## Features reused

- Phase 1 source registration, document retrieval and parsing, immutable policy versions, evidence linked rule facts and human fact review.
- Phase 2 canonical service mapping, Medicare metadata and applicability filtering, authorization comparisons, variations, investigation leads, human annotations and evaluation runs.

## New features

- `/api/healthcare-dashboard/overview` computes real counts and current authorization/variation distributions. Its validation count uses approved human annotations; accuracy uses the latest stored evaluation run.
- `/api/healthcare-dashboard/matrix` returns current normalized policy rows and separate applicable Medicare NCD/LCD/article records. An LCD requires a matching jurisdiction.
- Evidence, variation, insight, policy change and pipeline APIs support the integrated admin page at `/admin/healthcare-dashboard`.
- Two-version comparison uses stored document segments and supported facts. It ignores whitespace-only text changes, preserves page or section references, and classifies supported authorization and coding changes separately from text additions/removals.
- Background pipeline runs record stages, errors, warnings, actor and configuration. The orchestrator calls existing ingestion, extraction, normalization, comparison and evaluation services. A failed source can leave a partially completed run.
- Repeated comparisons with an unchanged current version set reuse the latest comparison instead of creating duplicate findings.

## API overview

All routes are under `/api/healthcare-dashboard` and require the existing admin Bearer token. List responses use `{success,data:{items,total,page,limit}}`.

| Area | Routes |
| --- | --- |
| Overview | `GET /overview`, `GET /accuracy` |
| Matrix | `GET /matrix?service=&payers=&jurisdiction=&at=` |
| Evidence | `GET /evidence/:id` |
| Findings | `GET /variations`, `GET /variations/:id`, `GET /insights`, `GET /insights/:id` |
| Changes | `GET /policies/:id/changes`, `POST /policies/:id/compare-versions` with `fromVersion`, `toVersion` |
| Pipeline | `GET /runs`, `POST /runs` with `mode`, `GET /runs/:id` |

Pipeline modes: `FULL`, `INGEST`, `EXTRACT`, `NORMALIZE`, `BENCHMARK`, `EVALUATE`. Optional run selectors are `payer`, `source`, `policy`, `dataset`. `FULL` executes these stages in order; evaluation is skipped with a warning when no approved dataset was selected.

## Actual data and test results

- Verified public payer sources retrieved in this workspace: **0**.
- Verified CMS source records retrieved: **0**.
- Human-labeled policies: **0**. Approved-label evaluation runs: **0**.
- Actual precision, recall and F1: **unavailable**.
- Backend regression: `npm test -- --runInBand` — **10 suites, 83 tests passed**.
- Frontend: `npm run build` — **passed**, with a Vite bundle size warning.
- No MongoDB-backed end-to-end pipeline run or browser walkthrough was performed. Consequently, the full hackathon demonstration is not verified.

## Acceptance checklist

| # | Status | Reason |
| --- | --- | --- |
| 1 | PARTIALLY IMPLEMENTED | Modules are mounted together; Phase 1 and 2 remain incomplete. |
| 2 | PASS | Overview uses actual database aggregates and counts. |
| 3 | PARTIALLY IMPLEMENTED | Current normalized rows display; advanced fields and filters are missing. |
| 4 | PARTIALLY IMPLEMENTED | Separate jurisdiction-filtered Medicare rows; no verified CMS data. |
| 5 | PARTIALLY IMPLEMENTED | Supported authorization differences only. |
| 6 | PASS | Stored evidence can be opened from findings. |
| 7 | PARTIALLY IMPLEMENTED | Existing insight explanations and evidence display; categories incomplete. |
| 8 | PASS | Admin can approve or reject insights through the existing API. |
| 9 | PASS | Same-policy versions can be compared. |
| 10 | PARTIALLY IMPLEMENTED | Text, authorization and coding changes classified; other fields depend on missing extraction. |
| 11 | PASS | Historical versions remain stored and retrievable. |
| 12 | PARTIALLY IMPLEMENTED | Pipeline runs from the admin page, but no live run was verified. |
| 13 | PASS | Stages, errors and warnings are persisted and displayed. |
| 14 | PARTIALLY IMPLEMENTED | Configuration is stored; full model/catalog provenance is absent. |
| 15 | NOT IMPLEMENTED | No scheduled refresh service. |
| 16 | PARTIALLY IMPLEMENTED | Core endpoints connected; some workflows remain API-only. |
| 17 | PASS | Metrics query MongoDB, not demo values. |
| 18 | PASS | Accuracy is unavailable without an approved-label evaluation run. |
| 19 | PARTIALLY IMPLEMENTED | 83 tests pass; integration and browser coverage incomplete. |
| 20 | NOT IMPLEMENTED | No verified real-source end-to-end demonstration. |

## Setup and execution

Start MongoDB or configure an existing MongoDB URI. In separate PowerShell terminals:

```powershell
cd C:\Users\Varun\Desktop\Focal_fin\backend\backend
npm install
# Set MONGODB_URI, JWT_SECRET and ADMIN_PASSWORD in .env as described in .env.example
npm run dev
```

```powershell
cd C:\Users\Varun\Desktop\Focal_fin\frontend
npm install
npm run dev
```

Sign in at `/admin/login`, then open `/admin/healthcare-dashboard`. To execute the full pipeline from an authenticated API client, send `POST http://localhost:5000/api/healthcare-dashboard/runs` with JSON body `{"mode":"FULL"}` and the admin Bearer token. Retrieve its ID with `GET /api/healthcare-dashboard/runs` and inspect `GET /api/healthcare-dashboard/runs/:id`.

## Known limitations

Phase 1 extraction covers only a few deterministic fields. Phase 2 lacks a verified CMS data set and the required 10–15 approved human annotations. These gaps prevent real benchmark scores and a complete judge demonstration. The in-process pipeline worker does not survive a server restart and has no scheduler. Version comparison currently uses paragraph-level segments; it does not identify every semantic change. Dashboard pagination applies to list APIs, while the matrix and overview need scaling work for a large corpus. Source URL retrieval still needs DNS rebinding hardening before arbitrary untrusted registration. No screenshots are provided because a running MongoDB-backed UI was not available to verify.
