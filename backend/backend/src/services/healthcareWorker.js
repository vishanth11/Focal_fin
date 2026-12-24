const { PipelineRun } = require('../models/HealthcareOperations');
const { PolicySource } = require('../models/HealthcarePolicy');
const { startPipeline, executePipeline } = require('./healthcareOperationsService');
const logger = require('../utils/logger');

let timer = null;
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const now = new Date();
    const due = await PolicySource.find({ enabled: true, refreshHours: { $gte: 24 }, nextRunAt: { $lte: now } }).limit(10);
    for (const source of due) {
      source.nextRunAt = new Date(now.getTime() + source.refreshHours * 3600_000);
      await source.save();
      await startPipeline({ mode: 'INGEST', source: source._id }, 'scheduler');
    }
    const queued = await PipelineRun.findOneAndUpdate({ status: 'QUEUED' }, { $set: { status: 'RUNNING', startedAt: now } }, { sort: { createdAt: 1 }, new: true });
    if (queued) await executePipeline(queued._id);
  } catch (error) { logger.error('Healthcare worker tick failed', { error: error.message }); }
  finally { busy = false; }
}
async function startWorker() {
  await PipelineRun.updateMany({ status: 'RUNNING' }, { $set: { status: 'FAILED', completedAt: new Date() }, $push: { warnings: 'Server stopped during execution; run again after review' } });
  if (!timer) { timer = setInterval(tick, Number(process.env.POLICY_WORKER_POLL_MS || 30000)); timer.unref(); }
  setImmediate(tick);
}
function stopWorker() { if (timer) clearInterval(timer); timer = null; }
module.exports = { tick, startWorker, stopWorker };
