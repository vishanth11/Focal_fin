const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { Payer, Policy, PolicyVersion, Document, Segment, Fact, Evidence } = require('../src/models/HealthcarePolicy');
const { Dataset } = require('../src/models/HealthcareIntelligence');

async function main() {
  const uri = process.env.POLICY_PILOT_MONGODB_URI || 'mongodb://127.0.0.1:27017/focal_healthcare_curated_pilot';
  const name = new URL(uri).pathname.slice(1).split('?')[0];
  if (!name.endsWith('_pilot')) throw new Error('Annotation export requires an isolated _pilot database');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const items = [];
    for (const policy of await Policy.find().populate('payer')) {
      const version = await PolicyVersion.findById(policy.currentVersion);
      if (!version) continue;
      const document = await Document.findById(version.document).select('-original');
      items.push({ payer: policy.payer?.name, policyId: String(policy._id), title: policy.title, sourceUrl: document?.sourceUrl, documentType: document?.documentType, versionId: String(version._id), versionNumber: version.number, contentHash: version.hash, effectiveDate: version.effectiveDate || null, segmentCount: await Segment.countDocuments({ version: version._id }), extractedFactCount: await Fact.countDocuments({ version: version._id }), evidenceCount: await Evidence.countDocuments({ version: version._id }), annotationStatus: 'PENDING_HUMAN_REVIEW', approvedLabels: 0 });
    }
    items.sort((a, b) => a.payer.localeCompare(b.payer) || a.title.localeCompare(b.title));
    const dataset = await Dataset.findOneAndUpdate({ version: 'pilot-2026-12-23-v1' }, { $set: { name: 'Public sleep policy annotation candidates', policyVersions: items.map(x => x.versionId), status: 'DRAFT' } }, { upsert: true, new: true });
    const output = path.resolve(__dirname, '../../../HEALTHCARE_ANNOTATION_QUEUE.json');
    fs.writeFileSync(output, `${JSON.stringify({ generatedAt: new Date().toISOString(), database: name, datasetId: String(dataset._id), datasetVersion: dataset.version, policyCount: items.length, approvedHumanLabels: 0, policies: items }, null, 2)}\n`);
    console.log(JSON.stringify({ output, datasetId: String(dataset._id), policyCount: items.length, approvedHumanLabels: 0 }));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
