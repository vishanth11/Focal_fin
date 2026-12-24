# Healthcare policy benchmarking: verified status

**Status: partially complete (23 December 2026).** The implementation extends the existing FOCAL Express/Mongoose backend and React frontend. It is a real-data pilot, but it does not satisfy every acceptance criterion in the attached brief.

## Verified on the isolated local pilot database

- 12 real public documents ingested: 3 Aetna, 3 UnitedHealthcare, 1 Cigna, and 5 CMS (2 NCDs, 2 LCDs, 1 article). Four payer identities, 12 policies, 12 original documents and versions, and 5 Medicare metadata records are stored in `focal_healthcare_curated_pilot`. A superseded Cigna URL failed with HTTP 404 and remains visible in history; a current public URL was then ingested.
- PDF and HTML text, page/section segments, source URLs, SHA-256 hashes, and fact-specific evidence are persisted. The pilot produced 365 facts with 365 evidence records. Extraction is primarily procedure-code references; it is not comprehensive clinical or payment extraction.
- Rerunning ingestion classified unchanged sources as `SKIPPED` and created no duplicate versions or facts. A real changed policy version was not observed. Version-diff logic is covered by fixtures only.
- An authenticated MongoDB-backed API check passed overview, policy, extraction, evidence, matrix and run routes, plus a queued normalization run processed by the worker. The actual frontend was opened against this database and showed the policy matrix and exact PDF page evidence.
- A scoped Aetna–UnitedHealthcare Sleep studies comparison used source-supported code 95807. Its result is `PARTIALLY_COMPARABLE`; coverage and authorization are `UNKNOWN`, and no supported variation or investigation lead was created. Broader rows needing review show `NEEDS_HUMAN_REVIEW`.
- The 12 policy versions are in a `DRAFT` annotation dataset and [export queue](HEALTHCARE_ANNOTATION_QUEUE.json). There are **zero approved human labels**, so precision, recall, F1 and exact-match evaluation are unavailable.

## Acceptance assessment

| Requirement | Status | Evidence or remaining work |
| --- | --- | --- |
| Public ingestion; multiple sources | Complete and verified | 12 official payer/CMS documents in isolated MongoDB |
| PDF/HTML and evidence | Partially implemented | Text and page/section evidence verified; table extraction limited; OCR adapter absent |
| Versions and effective dates | Partially implemented | Duplicate/hash handling verified; date parsing and fixture update tests; no observed real update |
| Broad structured extraction | Partially implemented | Source-backed codes and limited authorization; clinical, frequency, coverage and payment fields need expansion |
| Human fact review | Partially implemented | Approve/reject/correct API and UI; no approved pilot review |
| Medicare baseline | Partially implemented | Five genuine CMS pages retained; LCD jurisdiction/applicability unverified; no API/bulk connector |
| Normalization and comparison | Partially implemented | Conservative code+topic mapping and scoped real comparison; uncertain mappings need review |
| Variation and leads | Partially implemented | Engine exists; zero genuine supported differences in pilot comparison |
| 10–15 document evaluation set | Complete and verified | 12 real versions, URLs and draft export |
| Gold labels and metrics | Blocked by external dependency | Human review required; zero approved labels and no valid metrics |
| Dashboard and evidence viewer | Complete and verified for pilot | Live counts, matrix and source-page evidence opened in frontend |
| Durable runs and scheduled refresh | Partially implemented | Mongo queue/worker verified once; schedule, restart and multi-instance behavior unverified |
| Real database integration | Complete and verified for pilot | Isolated local MongoDB, authenticated API and frontend checked |
| Regression checks | Complete and verified | Results below |
| Reproducible demo | Partially implemented | [Demo guide](HEALTHCARE_DEMO.md); variation, metrics and real update cannot be shown honestly |

## Design and limitations

The source registry records check/success/failure times, refresh cadence and retry state. Retrieval limits size and time, checks content type and public reachability, respects robots instructions, and pins DNS results. Originals are stored in MongoDB and normalized content hashes prevent HTML boilerplate changes from generating false versions. Each extracted fact points to evidence with source URL, version and location. Unknown values stay unknown.

The worker processes persisted queued runs outside HTTP requests and marks interrupted running jobs as failed on startup. It is a single-process poller without distributed leasing. CMS applicability and LCD jurisdiction require manual validation before a record is used as baseline. Cigna's URL contains `mm_Future`, so current effective status should not be assumed. No real policy update, OCR scan, approved annotation, metric score, or genuine payer variation has been verified.

## Reproduction and tests

See [HEALTHCARE_DEMO.md](HEALTHCARE_DEMO.md) for isolated database commands, source manifest and walkthrough. Scripts refuse a database name without the `_pilot` suffix and do not reset user data.

Backend: **10 suites, 84 tests passed**. Frontend: **production build passed**. The previous Phase 1–3 reports describe implementation history; this report supersedes their older test counts and live-data statements.
