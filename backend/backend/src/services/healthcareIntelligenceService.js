const { Policy, PolicyVersion, Fact, Evidence } = require('../models/HealthcarePolicy');
const { CanonicalService, MedicarePolicy, NormalizedPolicy, Comparison, Variation, Insight, Annotation, EvaluationRun } = require('../models/HealthcareIntelligence');

const cleanCode = value => String(value || '').toUpperCase().replace(/[\s.-]/g, '');
const matchesDate = (record, at) => !at || (!record.effectiveDate || record.effectiveDate <= at) && (!record.endDate || record.endDate >= at);
const applicableMedicare = (records, { jurisdiction, at } = {}) => records.filter(r => r.kind === 'NCD' || (jurisdiction && r.jurisdiction && r.jurisdiction.toUpperCase() === jurisdiction.toUpperCase())).filter(r => matchesDate(r, at)).filter(r => r.status === 'ACTIVE');
function classifyService({ codes = [], title = '' }, services) {
  const normalized = codes.map(cleanCode);
  const titleMatches = s => [s.name, ...s.synonyms].some(term => term && title.toLowerCase().includes(term.toLowerCase()));
  const exact = services.filter(s => s.status === 'APPROVED' && titleMatches(s) && s.codes.some(c => normalized.includes(cleanCode(c))));
  if (exact.length === 1) return { service: exact[0], status: 'EXACT_CODE', confidence: 1 };
  if (exact.length > 1) return { service: null, status: 'NEEDS_REVIEW', confidence: null };
  if (normalized.length) return { service: null, status: 'NEEDS_REVIEW', confidence: null };
  const synonym = services.filter(s => s.status === 'APPROVED' && titleMatches(s));
  if (synonym.length === 1) return { service: synonym[0], status: 'SYNONYM', confidence: 0.7 };
  return { service: null, status: 'NEEDS_REVIEW', confidence: null };
}
function metric(gold, predicted) {
  const key = x => `${x.fieldName}:${JSON.stringify(x.value)}`;
  const g = new Set(gold.map(key)); const p = new Set(predicted.map(key));
  const tp = [...p].filter(x => g.has(x)).length, fp = p.size - tp, fn = g.size - tp;
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  return { tp, fp, fn, precision, recall, f1: precision === null || recall === null || precision + recall === 0 ? null : 2 * precision * recall / (precision + recall) };
}
async function normalizeVersion(versionId) {
  const version = await PolicyVersion.findById(versionId);
  if (!version) throw new Error('Policy version not found');
  const policy = await Policy.findById(version.policy);
  const facts = await Fact.find({ version: versionId, reviewStatus: { $in: ['SUPPORTED','HUMAN_VERIFIED'] } });
  const evidences = await Evidence.find({ fact: { $in: facts.map(f => f._id) } });
  const supported = facts.filter(f => evidences.some(e => String(e.fact) === String(f._id)));
  const codes = supported.filter(f => ['procedure_codes','diagnosis_codes'].includes(f.fieldName)).map(f => f.value);
  const mapping = classifyService({ codes, title: policy.title }, await CanonicalService.find());
  if (!mapping.service) { await NormalizedPolicy.updateMany({ version: versionId, reviewStatus: 'PENDING' }, { $set: { mappingStatus: 'NEEDS_REVIEW', mappingConfidence: null } }); return { status: 'NEEDS_REVIEW', reason: 'No unique approved service mapping' }; }
  const auth = supported.filter(f => f.fieldName === 'prior_authorization');
  const authorization = new Set(auth.map(f => f.value === true ? 'REQUIRED' : f.value === false ? 'NOT_REQUIRED' : 'UNKNOWN'));
  const value = authorization.size > 1 ? 'CONFLICTING' : authorization.values().next().value || 'UNKNOWN';
  const evidence = evidences.filter(e => supported.some(f => String(f._id) === String(e.fact))).map(e => e._id);
  return NormalizedPolicy.findOneAndUpdate({ version: versionId, service: mapping.service._id }, { $set: { policy: policy._id, mappingStatus: mapping.status, mappingConfidence: mapping.confidence, coverage: 'UNKNOWN', authorization: value, originalValues: { title: policy.title, codes, priorAuthorization: auth.map(f => f.value) }, evidence } }, { upsert: true, new: true, runValidators: true });
}
function compareRows(rows) {
  if (rows.length < 2) return { comparability: 'NOT_COMPARABLE', differences: [] };
  if (rows.some(r => r.policy?.policyType && rows[0].policy?.policyType && r.policy.policyType !== rows[0].policy.policyType)) return { comparability: 'NOT_COMPARABLE', differences: [] };
  if (rows.some(r => r.policy?.payer && rows.filter(x => String(x.policy?.payer?._id || x.policy?.payer) === String(r.policy.payer?._id || r.policy.payer)).length > 1)) return { comparability: 'NEEDS_HUMAN_REVIEW', differences: [] };
  if (rows.some(r => !r.evidence?.length || r.mappingStatus === 'NEEDS_REVIEW')) return { comparability: 'NEEDS_HUMAN_REVIEW', differences: [] };
  const known = rows.filter(r => !['UNKNOWN','CONFLICTING'].includes(r.authorization));
  const authValues = new Set(known.map(r => r.authorization));
  return { comparability: rows.every(r => r.mappingStatus === 'EXACT_CODE' && r.coverage !== 'UNKNOWN' && r.authorization !== 'UNKNOWN') ? 'FULLY_COMPARABLE' : 'PARTIALLY_COMPARABLE', differences: known.length >= 2 && authValues.size > 1 ? [{ category: 'AUTHORIZATION_DIFFERENCE', values: known.map(r => ({ version: r.version, value: r.authorization, evidence: r.evidence })) }] : [] };
}
async function compareService(serviceId, policyIds = null) {
  const candidateRows = await NormalizedPolicy.find({ service: serviceId }).populate({ path: 'policy', populate: { path: 'payer' } });
  const selected = policyIds ? new Set(policyIds.map(String)) : null;
  const rows = candidateRows.filter(r => String(r.policy?.currentVersion) === String(r.version) && (!selected || selected.has(String(r.policy?._id))));
  const latest = await Comparison.findOne({ service: serviceId, engineVersion: 'comparison-v2', versions: { $all: rows.map(r => r.version), $size: rows.length } }).sort({ createdAt: -1 });
  if (latest) return latest;
  const result = compareRows(rows);
  const comparison = await Comparison.create({ service: serviceId, versions: rows.map(r => r.version), comparability: result.comparability, rows: rows.map(r => ({ policy: r.policy._id, payer: r.policy.payer?.name, version: r.version, authorization: r.authorization, coverage: r.coverage, evidence: r.evidence, mappingStatus: r.mappingStatus })), status: result.differences.length ? 'VARIATIONS_FOUND' : 'NO_SUPPORTED_VARIATION', engineVersion: 'comparison-v2' });
  for (const difference of result.differences) {
    const evidence = [...new Set(difference.values.flatMap(v => v.evidence.map(String)))];
    const scoring = { differenceMagnitude: 1, evidenceStrength: 1, mappingStrength: result.comparability === 'FULLY_COMPARABLE' ? 1 : 0.7 };
    const score = Math.round(100 * (scoring.differenceMagnitude + scoring.evidenceStrength + scoring.mappingStrength) / 3);
    const variation = await Variation.create({ comparison: comparison._id, service: serviceId, category: difference.category, values: difference.values, evidence, score, scoring });
    await Insight.create({ variation: variation._id, service: serviceId, category: 'PRIOR_AUTHORIZATION_RISK', explanation: 'Comparable policies state different prior authorization requirements.', investigationQuestion: 'Which payer requirement applied to the service and policy effective period for the claim under review?', evidence, priorityScore: score });
  }
  return comparison;
}
async function evaluateDataset(dataset) {
  const labels = await Annotation.find({ dataset: dataset._id, status: 'APPROVED' });
  if (!labels.length) throw new Error('No approved human labels; evaluation unavailable');
  const byVersion = new Map();
  for (const label of labels) { const key = String(label.policyVersion); if (!byVersion.has(key)) byVersion.set(key, []); byVersion.get(key).push(label); }
  const outcomes = [];
  for (const [version, gold] of byVersion) {
    const predicted = await Fact.find({ version, reviewStatus: { $ne: 'REJECTED' } });
    outcomes.push({ version, ...metric(gold, predicted) });
  }
  const predictions = await Fact.find({ version: { $in: [...byVersion.keys()] }, reviewStatus: { $ne: 'REJECTED' } });
  const keyed = items => items.map(x => ({ fieldName: `${x.policyVersion || x.version}:${x.fieldName}`, value: x.value }));
  const aggregate = metric(keyed(labels), keyed(predictions));
  const fields = [...new Set([...labels, ...predictions].map(x => x.fieldName))].sort();
  const perField = Object.fromEntries(fields.map(field => [field, metric(keyed(labels.filter(x => x.fieldName === field)), keyed(predictions.filter(x => x.fieldName === field)))]));
  const avg = key => { const values = Object.values(perField).map(x => x[key]).filter(x => x !== null); return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; };
  const labelKeys = new Set(keyed(labels).map(x => `${x.fieldName}:${JSON.stringify(x.value)}`));
  const predictionKeys = new Set(keyed(predictions).map(x => `${x.fieldName}:${JSON.stringify(x.value)}`));
  const exactMatch = labels.length ? [...labelKeys].filter(x => predictionKeys.has(x)).length / labelKeys.size : null;
  return EvaluationRun.create({ dataset: dataset._id, results: { policyCount: byVersion.size, approvedLabelCount: labels.length, predictionCount: predictions.length, missingPredictions: aggregate.fn, unsupportedPredictions: aggregate.fp, aggregate, perField, macro: { precision: avg('precision'), recall: avg('recall'), f1: avg('f1') }, exactMatch, outcomes }, model: 'rules', configuration: { exactValueMatch: true } });
}
module.exports = { cleanCode, matchesDate, applicableMedicare, classifyService, metric, compareRows, normalizeVersion, compareService, evaluateDataset };
