// Real, read-only public source collection into a dedicated local pilot database.
// Never points at the application database; requires an explicit *_pilot DB name.
const mongoose = require('mongoose');
const { Payer, PolicySource, Policy, PolicyVersion, Segment, Fact, Evidence } = require('../src/models/HealthcarePolicy');
const { ingestSource, extractVersion } = require('../src/services/healthcarePolicyService');
const { MedicarePolicy, CanonicalService, NormalizedPolicy, Variation } = require('../src/models/HealthcareIntelligence');
const { normalizeVersion, compareService } = require('../src/services/healthcareIntelligenceService');

const sources = [
  { payer: 'Aetna', url: 'https://www.aetna.com/cpb/medical/data/1_99/0004.html' },
  { payer: 'Aetna', url: 'https://www.aetna.com/cpb/medical/data/400_499/0452.html' },
  { payer: 'Aetna', url: 'https://www.aetna.com/cpb/medical/data/700_799/0710.html' },
  { payer: 'UnitedHealthcare', url: 'https://www.uhcprovider.com/content/dam/provider/docs/public/policies/comm-medical-drug/sleep-studies.pdf' },
  { payer: 'UnitedHealthcare', url: 'https://ams-prod.uhcprovider.com/content/dam/provider/docs/public/policies/comm-medical-drug/obstructive-sleep-apnea-treatment.pdf' },
  { payer: 'UnitedHealthcare', url: 'https://www.uhcprovider.com/content/dam/provider/docs/public/policies/medicaid-comm-plan/sleep-studies-cs.pdf' },
  { payer: 'Cigna', url: 'https://static.cigna.com/assets/chcp/pdf/coveragePolicies/medical/mm_Future/mm_0158_coveragepositioncriteria_obstructive_sleep_apnea_diag_trtment_svc.pdf' },
  { payer: 'Medicare', url: 'https://www.cms.gov/medicare-coverage-database/view/ncd.aspx?bc=18&chapter=all&ncdid=330&ncdver=1&sortBy=chapter', cmsId: '240.4.1', kind: 'NCD' },
  { payer: 'Medicare', url: 'https://www.cms.gov/medicare-coverage-database/view/ncd.aspx?ncdid=226&ncdver=2&ver=3', cmsId: '240.4', kind: 'NCD' },
  { payer: 'Medicare', url: 'https://www.cms.gov/medicare-coverage-database/view/lcd.aspx?LCDId=36839&articleId=58119', cmsId: 'L36839', kind: 'LCD' },
  { payer: 'Medicare', url: 'https://www.cms.gov/medicare-coverage-database/view/lcd.aspx?lcdid=36861', cmsId: 'L36861', kind: 'LCD' },
  { payer: 'Medicare', url: 'https://www.cms.gov/medicare-coverage-database/view/article.aspx?DocID=A53019&articleId=53019&bc=ggAAAAgAAAAA', cmsId: 'A53019', kind: 'ARTICLE' }
];

async function main() {
  const uri = process.env.POLICY_PILOT_MONGODB_URI || 'mongodb://127.0.0.1:27017/focal_healthcare_curated_pilot';
  const name = new URL(uri).pathname.slice(1).split('?')[0];
  if (!name.endsWith('_pilot')) throw new Error('Pilot database name must end with _pilot');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const results = [];
  try {
    for (const item of sources) {
      const payer = await Payer.findOneAndUpdate({ name: item.payer }, { $setOnInsert: { website: new URL(item.url).origin } }, { upsert: true, new: true });
      const source = await PolicySource.findOneAndUpdate({ payer: payer._id, url: item.url }, { $setOnInsert: { sourceType: 'DOCUMENT', enabled: true } }, { upsert: true, new: true });
      const job = await ingestSource(source._id);
      const policy = await Policy.findOne({ payer: payer._id, source: source._id });
      if (item.cmsId && policy && job.version) {
        const version = await PolicyVersion.findById(job.version);
        await MedicarePolicy.findOneAndUpdate({ kind: item.kind, cmsId: item.cmsId, jurisdiction: null }, { $set: { policy: policy._id, effectiveDate: version.effectiveDate, sourceUrl: item.url, status: 'UNKNOWN' } }, { upsert: true, new: true });
      }
      let extraction = null;
      if (job.version && job.status !== 'FAILED' && job.status !== 'NEEDS_REVIEW') extraction = await extractVersion(job.version);
      results.push({ payer: item.payer, url: item.url, ingestionStatus: job.status, error: job.error || null, policyId: policy?._id || null, versionId: job.version || null, hash: job.hash || null, segments: job.version ? await Segment.countDocuments({ version: job.version }) : 0, facts: job.version ? await Fact.countDocuments({ version: job.version }) : 0, evidence: job.version ? await Evidence.countDocuments({ version: job.version }) : 0, extractionStatus: extraction?.status || null });
    }
    const service = await CanonicalService.findOneAndUpdate({ name: 'Sleep studies' }, { $set: { category: 'SLEEP_MEDICINE', codes: ['95807'], synonyms: ['Obstructive Sleep Apnea in Adults'], provenance: 'Code 95807 and policy topic present in retrieved Aetna and UnitedHealthcare policies; pilot catalog review', status: 'APPROVED' } }, { upsert: true, new: true });
    const mappings = [];
    for (const result of results.filter(r => r.versionId && (r.url.endsWith('/0004.html') || r.url.endsWith('/sleep-studies.pdf')))) {
      const normalized = await normalizeVersion(result.versionId);
      mappings.push({ payer: result.payer, mappingStatus: normalized.mappingStatus || normalized.status, authorization: normalized.authorization || 'UNKNOWN', evidenceCount: normalized.evidence?.length || 0 });
    }
    const selectedPolicyIds = results.filter(r => r.policyId && (r.url.endsWith('/0004.html') || r.url.endsWith('/sleep-studies.pdf'))).map(r => r.policyId);
    const comparison = await compareService(service._id, selectedPolicyIds);
    console.log(JSON.stringify({ database: name, results, mappings, comparison: { id: comparison._id, comparability: comparison.comparability, status: comparison.status, variationCount: await Variation.countDocuments({ comparison: comparison._id }) } }, null, 2));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
