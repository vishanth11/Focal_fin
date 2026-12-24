import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { healthcarePoliciesApi as api } from '../services/api';

export default function HealthcarePoliciesPage() {
  const { isAdmin } = useApp();
  const [payers, setPayers] = useState([]);
  const [sources, setSources] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [stats, setStats] = useState({});
  const [payer, setPayer] = useState('');
  const [url, setUrl] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [extraction, setExtraction] = useState(null);
  const [versions, setVersions] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [corrections, setCorrections] = useState({});
  const load = async () => {
    try {
      const [p, s, l, j, st] = await Promise.all([api.get('/payers'), api.get('/sources'), api.get('/policies'), api.get('/jobs'), api.get('/stats')]);
      setPayers(p.items); setSources(s.items); setPolicies(l.items); setJobs(j.items); setStats(st);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);
  const run = async task => { setBusy(true); setError(''); try { await task(); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const select = async policy => {
    setSelected(policy); setExtraction(null);
    try {
      const v = await api.get(`/policies/${policy._id}/versions`); setVersions(v.items);
      if (policy.currentVersion?._id) setExtraction(await api.get(`/versions/${policy.currentVersion._id}/extraction`));
    } catch { setExtraction(null); }
  };
  if (!isAdmin) return <div className="max-w-5xl mx-auto p-10"><Link to="/admin/login">Admin sign in required →</Link></div>;
  return <div className="max-w-7xl mx-auto p-6 md:p-10 space-y-8 text-textDark">
    <div><h1 className="text-3xl font-bold">Healthcare policies</h1><p className="text-textMuted">Public source ingestion, version history, and evidence review</p></div>
    {error && <p role="alert" className="border border-red-500 p-3 text-red-400">{error}</p>}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{Object.entries(stats).map(([key, value]) => <div key={key} className="bg-surface border border-borderDark p-4"><strong className="text-2xl">{value}</strong><div className="text-xs uppercase text-textMuted">{key.replace(/([A-Z])/g, ' $1')}</div></div>)}</div>
    <section className="bg-surface border border-borderDark p-5 space-y-4"><h2 className="text-xl font-bold">Sources</h2><form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); run(async () => { await api.post('/sources', { payer, url }); setUrl(''); }); }}><select required value={payer} onChange={e => setPayer(e.target.value)} className="bg-pitch border p-2"><option value="">Select payer</option>{payers.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}</select><input required type="url" placeholder="Public PDF or HTML URL" value={url} onChange={e => setUrl(e.target.value)} className="bg-pitch border p-2 flex-1 min-w-64"/><button disabled={busy} className="bg-neon-yellow text-black px-4">Register URL</button></form><div className="flex flex-wrap gap-2">{['UnitedHealthcare','Aetna','Cigna','Elevance Health / Anthem','Humana'].filter(name => !payers.some(p => p.name === name)).map(name => <button key={name} disabled={busy} className="border px-2 py-1 text-sm" onClick={() => run(() => api.post('/payers', { name }))}>+ {name}</button>)}</div>{sources.map(s => <div key={s._id} className="flex gap-3 items-center border-t border-borderDark pt-3 text-sm"><span>{s.payer?.name}</span><a href={s.url} target="_blank" rel="noreferrer" className="underline truncate flex-1">{s.url}</a><span>{s.lastStatus || 'PENDING'}</span><button disabled={busy} onClick={() => run(() => api.post(`/sources/${s._id}/ingest`))} className="border px-2 py-1">Ingest</button></div>)}</section>
    <section className="bg-surface border border-borderDark p-5"><h2 className="text-xl font-bold mb-3">Ingestion history</h2>{jobs.map(j => <div key={j._id} className="text-sm border-t border-borderDark py-2">{j.status} · {j.documentUrl} {j.error && <span className="text-red-400">· {j.error}</span>}</div>)}</section>
    <section className="bg-surface border border-borderDark p-5"><h2 className="text-xl font-bold mb-3">Policy library</h2><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search titles" className="bg-pitch border p-2 mb-3 w-full"/>{policies.filter(p => p.title.toLowerCase().includes(search.toLowerCase())).map(p => <button key={p._id} onClick={() => select(p)} className="block text-left w-full border-t border-borderDark py-3 hover:text-neon-green">{p.title} · {p.payer?.name} · version {p.currentVersion?.number || '?'} · {p.currentVersion?.extractionStatus || 'NOT_STARTED'}</button>)}</section>
    {selected && <section className="bg-surface border border-borderDark p-5 space-y-4"><h2 className="text-xl font-bold">{selected.title}</h2><div>Type: {selected.policyType} · Effective: {selected.effectiveDate || 'Unknown'}</div><h3 className="font-bold">Versions</h3>{versions.map(v => <div key={v._id} className="border-t border-borderDark pt-2 flex gap-3">Version {v.number} · {v.hash.slice(0, 12)} <button className="underline" onClick={() => run(async () => { await api.post(`/versions/${v._id}/extract`); await select(selected); })}>Extract facts</button></div>)}<h3 className="font-bold">Extracted facts and evidence</h3>{extraction?.facts?.map(f => <div key={f._id} className="border-t border-borderDark pt-3"><div>{f.fieldName}: {JSON.stringify(f.value)} · confidence {f.systemConfidence} · {f.reviewStatus}</div>{f.evidence?.map(e => <blockquote key={e._id} className="text-sm text-textMuted border-l pl-3 my-2">“{e.textExcerpt}” · {e.pageNumber ? `page ${e.pageNumber}` : e.sectionHeading || 'HTML'} · version {versions.find(v => v._id === e.version)?.number || '?'}</blockquote>)}<div className="flex flex-wrap gap-2">{['ACCEPT','REJECT'].map(action => <button key={action} className="border px-2 py-1 text-xs" onClick={() => run(async () => { await api.post(`/facts/${f._id}/review`, { action }); await select(selected); })}>{action}</button>)}<input aria-label={`Correct ${f.fieldName}`} value={corrections[f._id] || ''} onChange={e => setCorrections({ ...corrections, [f._id]: e.target.value })} placeholder="Corrected value (JSON or text)" className="bg-pitch border p-1 text-xs"/><button disabled={!corrections[f._id]} className="border px-2 py-1 text-xs" onClick={() => run(async () => { let correctedValue = corrections[f._id]; try { correctedValue = JSON.parse(correctedValue); } catch { /* plain text */ } await api.post(`/facts/${f._id}/review`, { action: 'CORRECT', correctedValue }); await select(selected); })}>Correct</button></div></div>)}</section>}
  </div>;
}
