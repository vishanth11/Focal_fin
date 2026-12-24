const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const http = require('http');
const https = require('https');
const axios = require('axios');
const cheerio = require('cheerio');
const pdf = require('pdf-parse');
const robotsParser = require('robots-parser');
const { Payer, PolicySource, Policy, PolicyVersion, Document, Segment, IngestionJob, Extraction, Fact, Evidence } = require('../models/HealthcarePolicy');

const USER_AGENT = 'AcadX-PolicyResearch/1.0 (public policy indexing; contact site administrator)';
const MAX_BYTES = Number(process.env.POLICY_MAX_BYTES || 15_000_000);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const normalize = text => text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/[ \t]*\n[ \t]*\n[ \t]*/g, '\n\n').trim();
function publicUrl(raw) {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Public HTTP(S) URL required');
  return url;
}
function privateIp(ip) {
  if (net.isIP(ip) === 6) return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80') || ip.startsWith('::ffff:');
  const p = ip.split('.').map(Number);
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || p[0] === 169 && p[1] === 254 || p[0] === 172 && p[1] >= 16 && p[1] <= 31 || p[0] === 192 && p[1] === 168 || p[0] >= 224;
}
async function resolvePublic(raw) {
  const url = publicUrl(raw);
  const addresses = await dns.lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(x => privateIp(x.address))) throw new Error('Source resolves to a restricted address');
  return { url, address: addresses[0].address, family: addresses[0].family };
}
async function assertPublic(raw) { return (await resolvePublic(raw)).url; }
async function fetchPublic(raw, checkRobots = true) {
  const { url, address, family } = await resolvePublic(raw);
  const lookup = (_host, options, callback) => options?.all ? callback(null, [{ address, family }]) : callback(null, address, family);
  const agents = { httpAgent: new http.Agent({ lookup }), httpsAgent: new https.Agent({ lookup }), proxy: false };
  if (checkRobots) {
    const robotsUrl = `${url.origin}/robots.txt`;
    let robots;
    try { robots = await axios.get(robotsUrl, { ...agents, timeout: 7000, maxRedirects: 0, headers: { 'User-Agent': USER_AGENT } }); }
    catch (error) { if (!error.response || error.response.status !== 404) throw new Error('Robots policy unavailable or restricted'); }
    if (robots && !robotsParser(robotsUrl, String(robots.data)).isAllowed(raw, USER_AGENT)) throw new Error('Robots policy disallows this URL');
  }
  const response = await axios.get(raw, { ...agents, responseType: 'arraybuffer', timeout: Number(process.env.POLICY_TIMEOUT_MS || 12000), maxRedirects: 0, maxContentLength: MAX_BYTES, headers: { 'User-Agent': USER_AGENT, Accept: 'application/pdf,text/html' }, validateStatus: s => s >= 200 && s < 300 });
  return { data: Buffer.from(response.data), status: response.status, contentType: response.headers['content-type'] || '' };
}
function parseDate(text) {
  if (!text) return null;
  const numeric = String(text).trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const months = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
  const named = String(text).trim().match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  const parts = numeric ? [Number(numeric[3]), Number(numeric[1]) - 1, Number(numeric[2])] : named && months[named[1].toLowerCase()] !== undefined ? [Number(named[3]), months[named[1].toLowerCase()], Number(named[2])] : null;
  if (!parts) return null;
  const value = new Date(Date.UTC(...parts));
  return value.getUTCFullYear() === parts[0] && value.getUTCMonth() === parts[1] && value.getUTCDate() === parts[2] ? value : null;
}
function metadataFromSegments(segments) {
  const sample = segments.slice(0, 12).map(s => s.originalText).join('\n')
    .replace(/\b(20\d)\s+(\d)\b/g, '$1$2')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1/$2');
  const datePattern = '(\\d{1,2}[/-]\\d{1,2}[/-]\\d{4}|[A-Z][a-z]+\\s+\\d{1,2},?\\s+\\d{4})';
  const effective = sample.match(new RegExp(`\\bEffective(?:\\s+Date(?:\\s+of\\s+this\\s+Version)?)?\\s*[:.\\-]*\\s*${datePattern}`, 'i'));
  const publication = sample.match(new RegExp(`\\b(?:Publication|Published|Revision)\\s+Date\\s*[:.\\-]*\\s*${datePattern}`, 'i'));
  const policyNumber = sample.match(/\bPolicy\s+Number\s*:\s*([A-Z0-9 ]{4,24}?)\s+Effective\s+Date\b/i);
  const simpleNumber = sample.match(/\b(?:CPB\s+)?Number\s*:\s*([A-Z0-9]{4,16})\b/i);
  return { effectiveDate: effective ? parseDate(effective[1]) : null, originalEffectiveDateText: effective?.[1] || null, publicationDate: publication ? parseDate(publication[1]) : null, originalPublicationDateText: publication?.[1] || null, reference: policyNumber ? policyNumber[1].replace(/\s+/g, '') : simpleNumber?.[1] || null };
}
async function processDocument(data, type, url) {
  if (type === 'PDF') {
    if (data.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid PDF');
    const pages = [];
    const parsed = await pdf(data, { pagerender: async page => { const content = await page.getTextContent(); const text = content.items.map(item => item.str).join(' '); pages.push(text); return text; } });
    if (!normalize(parsed.text) || !pages.some(x => normalize(x).length >= 40)) return { title: null, segments: [], needsReview: true };
    return { title: parsed.info?.Title || null, segments: pages.map((text, index) => ({ pageNumber: index + 1, originalText: text, normalizedText: normalize(text), sourceUrl: url })).filter(x => x.normalizedText), needsReview: false };
  }
  const $ = cheerio.load(data.toString('utf8'));
  $('script,style,nav,footer,header,aside,form').not('#frmMainForm').remove();
  const title = $('title').first().text().trim() || $('h1').first().text().trim();
  const article = $('article').first();
  const main = $('main').first();
  const root = article.find('p,li,tr').length ? article : main.find('p,li,tr').length ? main : $('body');
  let heading = title || null;
  const segments = [];
  root.find('h1,h2,h3,h4,.document-view-section-title,.document-view-section-text,p,li,tr').each((_, element) => {
    const tag = element.tagName?.toLowerCase();
    const text = $(element).text().trim();
    if (!text) return;
    if (tag.startsWith('h') || $(element).is('.document-view-section-title')) { heading = text; return; }
    if ($(element).is('.document-view-section-text') && $(element).find('p,li,tr').length) return;
    if ((tag === 'li' || tag === 'tr') && $(element).find('p,li,tr').length) return;
    segments.push({ sectionHeading: heading, originalText: text, normalizedText: normalize(text), sourceUrl: url });
  });
  return { title, segments, needsReview: !segments.length, metadata: { effectiveDateText: $('#lblEffectiveDate').first().text().trim() || null } };
}
async function ingestSource(sourceId) {
  const source = await PolicySource.findById(sourceId).populate('payer');
  if (!source || !source.enabled) throw new Error('Enabled source required');
  const job = await IngestionJob.create({ payer: source.payer._id, source: source._id, documentUrl: source.url, status: 'IN_PROGRESS' });
  const started = Date.now();
  try {
    const response = await fetchPublic(source.url);
    if (source.sourceType === 'LISTING') {
      if (!/text\/html/i.test(response.contentType)) throw new Error('Listing source must be HTML');
      const $ = cheerio.load(response.data.toString('utf8'));
      const links = [...new Set($('a[href]').map((_, a) => { try { return new URL($(a).attr('href'), source.url).href; } catch { return null; } }).get())]
        .filter(link => link && link !== source.url && /\.(pdf|html?)(?:[?#]|$)/i.test(link))
        .filter(link => new URL(link).hostname === new URL(source.url).hostname).slice(0, Number(process.env.POLICY_DISCOVERY_LIMIT || 20));
      for (const link of links) await PolicySource.findOneAndUpdate({ payer: source.payer._id, url: link }, { $setOnInsert: { sourceType: 'DOCUMENT', enabled: true } }, { upsert: true });
      job.status = links.length ? 'COMPLETED' : 'NEEDS_REVIEW';
      job.fileSize = response.data.length; job.httpStatus = response.status; job.retrievedAt = new Date();
      job.durationMs = Date.now() - started; await job.save();
      source.lastCheckedAt = new Date(); source.lastSuccessAt = new Date(); source.lastStatus = job.status; source.lastError = null; source.retryCount = 0;
      if (source.refreshHours) source.nextRunAt = new Date(Date.now() + source.refreshHours * 3600_000);
      await source.save();
      return job;
    }
    const type = response.data.subarray(0, 5).toString() === '%PDF-' ? 'PDF' : /text\/html/i.test(response.contentType) ? 'HTML' : null;
    if (!type) throw new Error('Unsupported document type');
    const processed = await processDocument(response.data, type, source.url);
    const metadata = metadataFromSegments(processed.segments);
    if (!metadata.effectiveDate && processed.metadata?.effectiveDateText) {
      metadata.effectiveDate = parseDate(processed.metadata.effectiveDateText);
      metadata.originalEffectiveDateText = processed.metadata.effectiveDateText;
    }
    const rawHash = crypto.createHash('sha256').update(response.data).digest('hex');
    const hash = type === 'HTML' && processed.segments.length
      ? crypto.createHash('sha256').update(processed.segments.map(s => s.normalizedText).join('\n')).digest('hex')
      : rawHash;
    let policy = await Policy.findOne({ payer: source.payer._id, source: source._id });
    if (!policy) policy = await Policy.create({ payer: source.payer._id, source: source._id, title: processed.title || new URL(source.url).pathname.split('/').pop() || 'Untitled policy' });
    policy.lastCheckedAt = new Date();
    if (processed.title) policy.title = processed.title;
    if (metadata.reference && !policy.reference) policy.reference = metadata.reference;
    if (metadata.effectiveDate) policy.effectiveDate = metadata.effectiveDate;
    if (metadata.publicationDate) policy.publicationDate = metadata.publicationDate;
    await policy.save();
    const current = policy.currentVersion && await PolicyVersion.findById(policy.currentVersion);
    if (current?.hash === hash) { job.status = 'SKIPPED'; job.version = current._id; }
    else {
      const version = await PolicyVersion.create({ policy: policy._id, number: (current?.number || 0) + 1, previousVersion: current?._id, hash, effectiveDate: metadata.effectiveDate, publicationDate: metadata.publicationDate, originalEffectiveDateText: metadata.originalEffectiveDateText, originalPublicationDateText: metadata.originalPublicationDateText });
      const document = await Document.create({ policy: policy._id, version: version._id, sourceUrl: source.url, documentType: type, hash: rawHash, fileSize: response.data.length, contentType: response.contentType, original: response.data, title: processed.title });
      version.document = document._id;
      await version.save();
      if (processed.segments.length) await Segment.insertMany(processed.segments.map(s => ({ ...s, policy: policy._id, version: version._id, document: document._id })));
      policy.currentVersion = version._id;
      await policy.save();
      job.version = version._id;
      job.status = processed.needsReview ? 'NEEDS_REVIEW' : 'COMPLETED';
    }
    Object.assign(job, { httpStatus: response.status, fileSize: response.data.length, hash, documentType: type, retrievedAt: new Date() });
  } catch (error) { job.status = 'FAILED'; job.error = error.message.slice(0, 500); }
  job.durationMs = Date.now() - started;
  await job.save();
  source.lastCheckedAt = new Date(); source.lastStatus = job.status;
  if (job.status === 'FAILED') { source.lastError = job.error; source.retryCount += 1; if (/restricted|disallows|Robots policy unavailable/i.test(job.error || '')) source.enabled = false; }
  else { source.lastSuccessAt = new Date(); source.lastError = null; source.retryCount = 0; }
  if (source.refreshHours && source.enabled) source.nextRunAt = new Date(Date.now() + source.refreshHours * 3600_000 * Math.min(4, 2 ** Math.min(source.retryCount, 2)));
  await source.save();
  return job;
}
async function extractVersion(versionId) {
  const version = await PolicyVersion.findById(versionId);
  if (!version) throw new Error('Version not found');
  const previous = await Extraction.findOne({ version: version._id, provider: 'rules' }).sort({ createdAt: -1 });
  if (previous) return previous;
  const segments = await Segment.find({ version: version._id });
  const extraction = await Extraction.create({ policy: version.policy, version: version._id, status: 'IN_PROGRESS', provider: 'rules' });
  const candidates = [];
  for (const segment of segments) {
    const text = segment.originalText;
    const rules = [
      ['prior_authorization', /\bprior authorization (?:is )?(required|not required)\b/i, m => m[1].toLowerCase() === 'required'],
      ['procedure_codes', /\b(?:CPT|HCPCS)\s*(?:code[s]?:?\s*)?([A-Z]?\d{4,5})\b/ig, m => m[1]],
      ['diagnosis_codes', /\b(?:ICD-10(?:-CM)?)\s*(?:code[s]?:?\s*)?([A-Z]\d{2}(?:\.\d{1,4})?)\b/ig, m => m[1].toUpperCase()]
    ];
    for (const [fieldName, re, value] of rules) {
      for (const match of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) candidates.push({ fieldName, value: value(match), excerpt: match[0], segment });
    }
    const codeSystem = /\bCPT\b|\bHCPCS\b/i.test(segment.sectionHeading || '') ? 'procedure_codes' : /\bICD(?:-10)?\b/i.test(segment.sectionHeading || '') ? 'diagnosis_codes' : null;
    const leadingCode = text.match(/^\s*([A-Z]?\d{4,5}|[A-Z]\d{2}(?:\.\d{1,4})?)\b/);
    if (codeSystem && leadingCode) candidates.push({ fieldName: codeSystem, value: leadingCode[1].toUpperCase(), excerpt: leadingCode[1], segment });
  }
  for (const candidate of candidates) {
    const startOffset = candidate.segment.originalText.indexOf(candidate.excerpt);
    if (startOffset < 0) continue;
    const fact = await Fact.create({ extraction: extraction._id, policy: version.policy, version: version._id, fieldName: candidate.fieldName, value: candidate.value, extractionMethod: 'rules-v2', systemConfidence: 0.85, reviewStatus: 'SUPPORTED' });
    await Evidence.create({ fact: fact._id, policy: version.policy, version: version._id, document: version.document, segment: candidate.segment._id, sourceUrl: candidate.segment.sourceUrl, pageNumber: candidate.segment.pageNumber, sectionHeading: candidate.segment.sectionHeading, textExcerpt: candidate.excerpt, startOffset, endOffset: startOffset + candidate.excerpt.length, extractionMethod: 'rules-v2' });
  }
  extraction.status = candidates.length ? 'COMPLETED' : 'NEEDS_REVIEW'; extraction.overallConfidence = candidates.length ? 0.85 : null; await extraction.save();
  version.extractionStatus = extraction.status; await version.save();
  return extraction;
}
module.exports = { publicUrl, assertPublic, fetchPublic, processDocument, ingestSource, extractVersion, normalize, parseDate, metadataFromSegments };
