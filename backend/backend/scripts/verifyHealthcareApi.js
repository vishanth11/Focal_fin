const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const uri = process.env.POLICY_PILOT_MONGODB_URI || 'mongodb://127.0.0.1:27017/focal_healthcare_curated_pilot';
const name = new URL(uri).pathname.slice(1).split('?')[0];
if (!name.endsWith('_pilot')) throw new Error('Pilot database name must end with _pilot');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated-pilot-api-test-secret';
const app = require('../src/app');
const { Policy, Evidence } = require('../src/models/HealthcarePolicy');
const { CanonicalService } = require('../src/models/HealthcareIntelligence');
const { tick } = require('../src/services/healthcareWorker');
const auth = { Authorization: `Bearer ${jwt.sign({ id: 'pilot-reviewer', role: 'admin' }, process.env.JWT_SECRET)}` };
async function main() {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const policy = await Policy.findOne({ title: /Sleep Studies/ });
    const evidence = await Evidence.findOne({ policy: policy?._id });
    const service = await CanonicalService.findOne({ name: 'Sleep studies' });
    const paths = ['/api/healthcare-dashboard/overview', '/api/healthcare-policies/policies', `/api/healthcare-policies/versions/${policy?.currentVersion}/extraction`, `/api/healthcare-dashboard/evidence/${evidence?._id}`, `/api/healthcare-dashboard/matrix?service=${service?._id}`, '/api/healthcare-dashboard/runs'];
    const results = [];
    for (const path of paths) { const response = await request(app).get(path).set(auth); results.push({ path, status: response.status, success: response.body.success }); }
    const started = await request(app).post('/api/healthcare-dashboard/runs').set(auth).send({ mode: 'NORMALIZE' });
    if (started.status === 202) await tick();
    const completed = await request(app).get(`/api/healthcare-dashboard/runs/${started.body.data?._id}`).set(auth);
    results.push({ path: 'POST /runs → worker → GET /runs/:id', status: completed.status, success: completed.body.data?.status === 'COMPLETED', stages: completed.body.data?.stages?.map(s => ({ name: s.name, status: s.status, count: s.count })) });
    console.log(JSON.stringify({ database: name, results }, null, 2));
    if (results.some(x => x.status !== 200 || !x.success)) process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
