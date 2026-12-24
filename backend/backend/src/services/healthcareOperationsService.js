const { Payer, PolicySource, Policy, PolicyVersion, Segment, Fact, Evidence, Extraction } = require('../models/HealthcarePolicy');
const { CanonicalService, NormalizedPolicy, MedicarePolicy, Comparison, Variation, Insight, Dataset, Annotation, EvaluationRun } = require('../models/HealthcareIntelligence');
const { PipelineRun, PolicyChange } = require('../models/HealthcareOperations');
const ingestion = require('./healthcarePolicyService');
const intelligence = require('./healthcareIntelligenceService');

const canonicalText = value => String(value || '').replace(/\s+/g, ' ').trim();
function diffSegments(oldSegments, newSegments) {
  const key = x => canonicalText(x.normalizedText || x.originalText);
  const oldSet = new Set(oldSegments.map(key).filter(Boolean));
  const newSet = new Set(newSegments.map(key).filter(Boolean));
  return {
    added: newSegments.filter(x => key(x) && !oldSet.has(key(x))).map(x => ({ text: x.originalText, pageNumber: x.pageNumber, sectionHeading: x.sectionHeading, sourceUrl: x.sourceUrl, segment: x._id })),
    removed: oldSegments.filter(x => key(x) && !newSet.has(key(x))).map(x => ({ text: x.originalText, pageNumber: x.pageNumber, sectionHeading: x.sectionHeading, sourceUrl: x.sourceUrl, segment: x._id }))
  };
}
function diffFacts(oldFacts, newFacts) {
  const fields = [...new Set([...oldFacts, ...newFacts].map(f => f.fieldName))];
  const changes = [];
  for (const field of fields) {
    const values = facts => [...new Set(facts.filter(f => f.fieldName === field).map(f => JSON.stringify(f.value)))].sort();
    const before = values(oldFacts), after = values(newFacts);
    if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ fieldName: field, before: before.map(JSON.parse), after: after.map(JSON.parse) });
  }
  return changes;
}
function categories(diff, structured) {
  const values = [];
  if (diff.added.length) values.push('ADDED_CONTENT');
  if (diff.removed.length) values.push('REMOVED_CONTENT');
  for (const change of structured) {
    if (change.fieldName === 'prior_authorization') values.push('AUTHORIZATION_CHANGED');
    else if (['procedure_codes','diagnosis_codes','modifiers'].includes(change.fieldName)) values.push('CODING_CHANGED');
    else if (change.fieldName === 'coverage_decision') values.push('COVERAGE_CHANGED');
    else if (change.fieldName === 'frequency_limits') values.push('FREQUENCY_CHANGED');
    else if (change.fieldName === 'payment_rules') values.push('PAYMENT_RULE_CHANGED');
    else if (change.fieldName === 'clinical_criteria') values.push('CRITERIA_CHANGED');
  }
  return [...new Set(values)];
}
async function compareVersions(fromId, toId) {
  const [from, to] = await Promise.all([PolicyVersion.findById(fromId), PolicyVersion.findById(toId)]);
  if (!from || !to || String(from.policy) !== String(to.policy)) throw new Error('Versions must belong to the same policy');
  const [oldSegments, newSegments, oldFacts, newFacts] = await Promise.all([
    Segment.find({ version: fromId }), Segment.find({ version: toId }), Fact.find({ version: fromId, reviewStatus: { $in: ['SUPPORTED','HUMAN_VERIFIED'] } }), Fact.find({ version: toId, reviewStatus: { $in: ['SUPPORTED','HUMAN_VERIFIED'] } })
  ]);
  const diff = diffSegments(oldSegments, newSegments);
  const structured = diffFacts(oldFacts, newFacts);
  return PolicyChange.findOneAndUpdate({ fromVersion: fromId, toVersion: toId }, { $set: { policy: from.policy, ...diff, structuredChanges: structured, categories: categories(diff, structured), detectedAt: new Date() } }, { upsert: true, new: true, runValidators: true });
}
async function overview() {
  const [payers, policies, versions, extracted, medicare, normalized, comparisons, variations, insights, validated, evaluation] = await Promise.all([
    Payer.countDocuments(), Policy.countDocuments(), PolicyVersion.countDocuments(), PolicyVersion.countDocuments({ extractionStatus: 'COMPLETED' }), MedicarePolicy.countDocuments(), NormalizedPolicy.countDocuments({ mappingStatus: { $ne: 'NEEDS_REVIEW' } }), Comparison.countDocuments({ comparability: { $in: ['FULLY_COMPARABLE','PARTIALLY_COMPARABLE'] } }), Variation.countDocuments(), Insight.countDocuments(),
    Annotation.distinct('policyVersion', { status: 'APPROVED' }).then(x => x.length), EvaluationRun.findOne().sort({ createdAt: -1 }).lean()
  ]);
  const authorization = await NormalizedPolicy.aggregate([{ $group: { _id: '$authorization', count: { $sum: 1 } } }]);
  const variationsByCategory = await Variation.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]);
  return { payers, policies, versions, extracted, medicare, normalized, comparisons, variations, insights, validated, evaluation: evaluation?.results || null, authorization, variationsByCategory };
}
const STAGES = {
  FULL: ['INGEST','EXTRACT','NORMALIZE','BENCHMARK','EVALUATE'], INGEST: ['INGEST'], EXTRACT: ['EXTRACT'], NORMALIZE: ['NORMALIZE'], BENCHMARK: ['BENCHMARK'], EVALUATE: ['EVALUATE']
};
async function startPipeline(config, actor) {
  const mode = config.mode || 'FULL';
  if (!STAGES[mode]) throw new Error('Unsupported pipeline mode');
  const active = await PipelineRun.findOne({ status: { $in: ['QUEUED','RUNNING'] }, mode, payer: config.payer || null, source: config.source || null, policy: config.policy || null });
  if (active) return { run: active, created: false };
  const run = await PipelineRun.create({ mode, payer: config.payer, source: config.source, policy: config.policy, dataset: config.dataset, triggeredBy: actor, stages: STAGES[mode].map(name => ({ name, status: 'QUEUED' })), reproducibility: { softwareVersion: process.env.npm_package_version || '1.0.0', extractionProvider: 'rules', normalization: 'exact-code-or-synonym-v1', comparison: 'authorization-v1', dataset: config.dataset || null, startedFrom: config } });
  return { run, created: true };
}
async function executePipeline(id) {
  const run = await PipelineRun.findById(id);
  if (!run) return;
  run.status = 'RUNNING'; run.startedAt = run.startedAt || new Date(); await run.save();
  let failed = 0;
  for (const stage of run.stages) {
    stage.status = 'RUNNING'; stage.startedAt = new Date(); await run.save();
    try {
      let count = 0;
      if (stage.name === 'INGEST') {
        const filter = { enabled: true }; if (run.source) filter._id = run.source; if (run.payer) filter.payer = run.payer;
        for (const source of await PolicySource.find(filter)) { const job = await ingestion.ingestSource(source._id); if (job.status === 'FAILED') { failed++; run.warnings.push(`${source._id}: ${job.error}`); } else count++; }
      } else if (stage.name === 'EXTRACT') {
        const filter = { extractionStatus: 'NOT_STARTED' };
        if (run.policy) filter.policy = run.policy;
        for (const version of await PolicyVersion.find(filter)) { try { await ingestion.extractVersion(version._id); count++; } catch (e) { failed++; run.warnings.push(`${version._id}: ${e.message}`); } }
      } else if (stage.name === 'NORMALIZE') {
        const filter = {}; if (run.policy) filter.policy = run.policy;
        for (const policy of await Policy.find(filter)) if (policy.currentVersion) { const item = await intelligence.normalizeVersion(policy.currentVersion); if (item?.status !== 'NEEDS_REVIEW') count++; }
      } else if (stage.name === 'BENCHMARK') {
        for (const service of await CanonicalService.find({ status: 'APPROVED' })) { const n = await NormalizedPolicy.countDocuments({ service: service._id }); if (n >= 2) { await intelligence.compareService(service._id); count++; } }
      } else if (stage.name === 'EVALUATE') {
        if (run.dataset) { const dataset = await Dataset.findById(run.dataset); if (dataset?.status === 'APPROVED') { await intelligence.evaluateDataset(dataset); count++; } else run.warnings.push('Evaluation skipped: approved dataset required'); }
        else run.warnings.push('Evaluation skipped: no dataset selected');
      }
      stage.count = count; stage.status = 'COMPLETED';
    } catch (error) { failed++; stage.status = 'FAILED'; stage.error = error.message.slice(0, 500); }
    stage.completedAt = new Date(); await run.save();
  }
  run.status = failed ? run.stages.some(s => s.status === 'COMPLETED') ? 'PARTIALLY_COMPLETED' : 'FAILED' : 'COMPLETED';
  run.completedAt = new Date(); await run.save();
  return run;
}
module.exports = { canonicalText, diffSegments, diffFacts, categories, compareVersions, overview, startPipeline, executePipeline };
