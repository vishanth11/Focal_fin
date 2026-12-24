const mongoose = require('mongoose');
const { Schema } = mongoose;
const PipelineRun = mongoose.model('HealthcarePipelineRun', new Schema({
  status: { type: String, enum: ['QUEUED','RUNNING','COMPLETED','PARTIALLY_COMPLETED','FAILED','CANCELLED'], default: 'QUEUED' },
  mode: { type: String, enum: ['FULL','INGEST','EXTRACT','NORMALIZE','BENCHMARK','EVALUATE'], required: true },
  payer: { type: Schema.Types.ObjectId, ref: 'HealthcarePayer' },
  source: { type: Schema.Types.ObjectId, ref: 'HealthcarePolicySource' },
  policy: { type: Schema.Types.ObjectId, ref: 'HealthcarePolicy' },
  dataset: { type: Schema.Types.ObjectId, ref: 'HealthcareValidationDataset' },
  triggeredBy: String,
  stages: [{ name: String, status: String, count: Number, error: String, startedAt: Date, completedAt: Date }],
  warnings: [String],
  reproducibility: Schema.Types.Mixed,
  startedAt: Date, completedAt: Date
}, { timestamps: true }));
PipelineRun.schema.index({ status: 1, createdAt: -1 });
const PolicyChange = mongoose.model('HealthcarePolicyChange', new Schema({
  policy: { type: Schema.Types.ObjectId, ref: 'HealthcarePolicy', required: true },
  fromVersion: { type: Schema.Types.ObjectId, ref: 'HealthcarePolicyVersion', required: true },
  toVersion: { type: Schema.Types.ObjectId, ref: 'HealthcarePolicyVersion', required: true },
  categories: [String],
  added: [Schema.Types.Mixed], removed: [Schema.Types.Mixed], structuredChanges: [Schema.Types.Mixed],
  detectedAt: { type: Date, default: Date.now }
}, { timestamps: true }));
PolicyChange.schema.index({ fromVersion: 1, toVersion: 1 }, { unique: true });
module.exports = { PipelineRun, PolicyChange };
