# Healthcare policy Phase 2 implementation report

## Status

> Historical phase report. The [final verified status](ACADX_FINAL_COMPLETION_REPORT.md) supersedes older live-source and test-count statements below.

Phase 2 is **partially implemented**. No payer or CMS records have been retrieved in a live end-to-end run, and no human-labeled validation dataset exists. No benchmarking or extraction accuracy result is claimed.

## Phase 1 compatibility assessment

The documented runnable repository is FOCAL (`backend/backend` and `frontend`), although the brief calls it AcadX. Phase 1 added Mongoose policy versions, facts and evidence without changing legacy collections. Its rules extractor covers explicit prior authorization and labelled code references only. Effective dates, coverage decisions, clinical criteria, frequency and payment rules are not reliably extracted. Phase 2 stores separate records referencing Phase 1 policy and version IDs; it does not overwrite original text, facts or versions.

## Implemented in this turn

- Mongoose collections for Medicare metadata, canonical services, normalized policies, comparisons, variations, payment integrity insights, validation datasets, human annotations and evaluation runs. Mongoose indexes are additive; there is no SQL migration in this MongoDB project.
- Manual official CMS URL registration using the Phase 1 retrieval, SHA-256, document and version path. NCD, LCD and billing article metadata are separate, and local records require a jurisdiction. A baseline query excludes LCDs without a matching jurisdiction and excludes records outside their effective period or without `ACTIVE` status.
- An approved service catalog and conservative mapping by exact code or controlled synonym. Ambiguous or unmapped services return `NEEDS_REVIEW`.
- Normalization of supported prior authorization facts. The original values and evidence IDs are retained. Missing coverage fields remain `UNKNOWN`.
- Comparisons that require two mapped, evidence-backed rows. Only a supported authorization difference currently creates a variation and potential investigation insight. Scores expose their components. The insight is a review lead, not a claim of loss or improper billing.
- Human annotation drafts, approval and separate evaluation runs. Exact-value precision, recall and F1 are calculated only when approved labels exist. No scores are generated for an empty dataset.
- Admin API under `/api/healthcare-intelligence` and an inspection page at `/admin/healthcare-intelligence`.

## Official CMS source assessment

CMS documents a [Coverage API](https://api.coverage.cms.gov/docs/swagger/index.html), but its data requests require a Bearer token issued after accepting license agreements. CMS also provides [MCD downloads](https://www.cms.gov/medicare-coverage-database/downloads/downloads.aspx) for NCDs, LCDs and articles. This implementation uses manually registered official CMS document URLs through the Phase 1 public document retriever. It does **not** implement API token acquisition or bulk download import. Registration requires a `cms.gov` host and never treats a test fixture as a retrieved CMS record.

## API overview

All endpoints use the existing admin JWT and `{success,data}` response envelope. List endpoints have `page` and `limit` parameters.

| Area | Routes |
| --- | --- |
| Medicare | `GET /medicare`, `POST /medicare/register`, `POST /medicare/:id/status`, `GET /medicare/baseline?service=&jurisdiction=&at=` |
| Service catalog | `GET /services`, `POST /services`, `POST /services/:id/approve` |
| Normalization | `POST /versions/:id/normalize`, `GET /normalized` |
| Comparison | `POST /services/:id/compare`, `GET /comparisons` |
| Findings | `GET /variations`, `GET /insights`, `POST /insights/:id/review` |
| Validation | `GET /datasets`, `POST /datasets`, `POST /datasets/:id/annotations`, `POST /annotations/:id/approve`, `POST /datasets/:id/approve`, `GET /datasets/:id/annotations`, `POST /datasets/:id/evaluate`, `GET /evaluations` |

## Validation dataset and metrics

Manually labeled policies: **0**. Payers covered: **none**. Fields evaluated: **none**. Evaluation runs: **0**. Precision, recall and F1: **unavailable**. Creating labels from unreviewed extraction results would not satisfy the required gold standard.

## Acceptance checklist

| # | Status | Reason |
| --- | --- | --- |
| 1 | PARTIALLY IMPLEMENTED | Manual official CMS URL retrieval exists; NCD/LCD/article live retrieval unverified. |
| 2 | PARTIALLY IMPLEMENTED | CMS metadata references common policy records; no live example. |
| 3 | PARTIALLY IMPLEMENTED | Jurisdiction and date filters implemented; complete CMS applicability unverified. |
| 4 | PARTIALLY IMPLEMENTED | Exact-code and synonym mapping only. |
| 5 | PASS | Original values and evidence references retained. |
| 6 | PARTIALLY IMPLEMENTED | Authorization comparison implemented for mapped records. |
| 7 | PARTIALLY IMPLEMENTED | Missing evidence and scope mismatches blocked; full comparability logic absent. |
| 8 | PARTIALLY IMPLEMENTED | Baseline query exists but no verified CMS records or live comparison. |
| 9 | FAIL | Authorization differences only; coverage and payment variations absent. |
| 10 | PARTIALLY IMPLEMENTED | Supported authorization findings include evidence and score components. |
| 11 | PARTIALLY IMPLEMENTED | Authorization review leads only. |
| 12 | PASS | A finding requires evidence from both compared policies. |
| 13 | NOT IMPLEMENTED | Zero human-labeled policies; 10–15 required. |
| 14 | PARTIALLY IMPLEMENTED | Exact-value metrics code exists; no approved labels to evaluate. |
| 15 | PARTIALLY IMPLEMENTED | Dataset and run models exist; no actual run. |
| 16 | PARTIALLY IMPLEMENTED | APIs and basic inspection interface exist; many editing workflows absent. |
| 17 | PASS | Phase 1 routes and models remain; regression suite run. |
| 18 | PARTIALLY IMPLEMENTED | Unit and existing tests run; live and full workflow tests absent. |

## Run and reproduce

```powershell
cd C:\Users\Varun\Desktop\Focal_fin\backend\backend
npm install
# Configure MONGODB_URI, JWT_SECRET and ADMIN_PASSWORD in .env
npm run dev
```

```powershell
cd C:\Users\Varun\Desktop\Focal_fin\frontend
npm install
npm run dev
```

Sign in at `/admin/login`; use `/admin/healthcare-policies` to ingest and extract policies, then `/admin/healthcare-intelligence` to register CMS URLs and manage service concepts. An evaluation becomes reproducible only after project reviewers create and approve real human labels. No fabricated sample results are supplied.

## Outstanding work

CMS API licensing/token flow or bulk dataset import; verified live NCD, LCD and article records; complete Phase 1 extraction; jurisdiction and contractor crosswalks; publication/effective date verification; code reference validation against official code sets; coverage, clinical, frequency, modifier and payment normalization; full variation and insight categories; 10–15 human-labeled policies; field, payer and topic metrics; full review interfaces; end-to-end tests. Existing Phase 1 URL retrieval still needs DNS rebinding hardening before arbitrary untrusted source registration.

## Verification performed

- `cd backend/backend; npm test -- --runInBand`: 9 suites, 80 tests passed.
- `cd frontend; npm run build`: passed, with Vite's bundle size warning.
- No MongoDB-backed Phase 2 integration run, live CMS ingestion, or human-label evaluation was performed.
