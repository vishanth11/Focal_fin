# Real-source healthcare policy demo

This demo uses a dedicated local MongoDB database named `focal_healthcare_curated_pilot`. The scripts reject any database name without the `_pilot` suffix and never clear collections. Run MongoDB locally and install dependencies in `backend/backend` and `frontend` with `npm install`.

## Populate and verify

In PowerShell from `backend/backend`:

```powershell
$env:POLICY_PILOT_MONGODB_URI='mongodb://127.0.0.1:27017/focal_healthcare_curated_pilot'
node scripts/verifyHealthcarePilot.js
node scripts/exportHealthcareAnnotationQueue.js
node scripts/verifyHealthcareApi.js
npm test -- --runInBand
```

`verifyHealthcarePilot.js` contains the actual Aetna, UnitedHealthcare, Cigna and CMS source URL manifest. It ingests 12 real pages/documents and logs each status. It is repeatable: unchanged documents are skipped. The annotation export writes `HEALTHCARE_ANNOTATION_QUEUE.json` in the repository root and creates a draft dataset with 12 policy versions. No labels are auto-approved.

## Open the app

In a new PowerShell terminal from `backend/backend`, use your local admin account values:

```powershell
$env:MONGODB_URI='mongodb://127.0.0.1:27017/focal_healthcare_curated_pilot'
$env:JWT_SECRET='<local-random-secret>'
$env:ADMIN_EMAIL='<local-admin-email>'
$env:ADMIN_PASSWORD='<local-admin-password>'
$env:PORT='5010'
$env:CORS_ORIGINS='http://127.0.0.1:5173,http://localhost:5173'
npm start
```

In another terminal from `frontend`:

```powershell
$env:VITE_API_URL='http://127.0.0.1:5010/api'
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173/admin/login`, sign in, then visit the Healthcare Dashboard, Policies and Intelligence pages from the navigation.

## Judge walkthrough

1. Show the source registry and a successful ingestion job. The old Cigna 404 remains as an honest failure/retry example.
2. Open an Aetna HTML policy and a UnitedHealthcare PDF policy. Show stored version, extracted fact and exact section/page evidence. The UnitedHealthcare Sleep Studies document has a CPT 95807 evidence reference on PDF page 15.
3. Open the Medicare records. Explain that NCD/LCD source records are present, while jurisdiction and applicability are not yet clinically verified.
4. Select Sleep studies in the matrix. The scoped Aetna/UnitedHealthcare comparison is partial; coverage and authorization remain unknown. Do not claim a policy variation without two supported values.
5. Review or correct an extracted fact in the Policies page. Keep the distinction between extracted data and human-approved truth.
6. Open the draft annotation dataset in Intelligence and export it. Show zero approved labels and unavailable precision/recall/F1.
7. Show run history and trigger a normalization run. The worker completes a queued run outside the HTTP request.
8. Show version history. Only duplicate handling is verified with real documents; version-diff behavior uses test fixtures because no changed official policy was observed.

## Scope and cleanup

This pilot is reproducible only while the public source URLs remain accessible. It uses publicly retrievable documents and no paid AI service. No real variation, approved gold labels, metrics, scanned PDF OCR or complete clinical/payment extraction is claimed. To remove pilot data, explicitly drop only the `focal_healthcare_curated_pilot` database after verifying its name; do not run cleanup against the main FOCAL database.
