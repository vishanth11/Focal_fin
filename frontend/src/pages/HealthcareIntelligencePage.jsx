import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { healthcareIntelligenceApi as api } from '../services/api';

export default function HealthcareIntelligencePage() {
  const { isAdmin } = useApp();
  const [data, setData] = useState({});
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [codes, setCodes] = useState('');
  const [kind, setKind] = useState('NCD');
  const [cmsId, setCmsId] = useState('');
  const [url, setUrl] = useState('');
  const [jurisdiction, setJurisdiction] = useState('');
  const [datasetVersion, setDatasetVersion] = useState('');
  const [datasetName, setDatasetName] = useState('');
  const load = async () => {
    try {
      const keys = ['medicare','services','normalized','comparisons','variations','insights','datasets','evaluations'];
      const values = await Promise.all(keys.map(key => api.get(`/${key}`)));
      setData(Object.fromEntries(keys.map((key, i) => [key, values[i].items])));
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);
  const run = async (path, body) => { setError(''); try { await api.post(path, body); await load(); } catch (e) { setError(e.message); } };
  const exportDataset = async id => { try { const data = await api.get(`/datasets/${id}/export`); const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `policy-annotations-${id}.json`; link.click(); URL.revokeObjectURL(link.href); } catch (e) { setError(e.message); } };
  if (!isAdmin) return <div className="max-w-5xl mx-auto p-10"><Link to="/admin/login">Admin sign in required →</Link></div>;
  return <div className="max-w-7xl mx-auto p-6 md:p-10 space-y-7 text-textDark">
    <h1 className="text-3xl font-bold">Policy intelligence</h1>
    <p className="text-textMuted">CMS records, service mappings, comparisons, and evaluation runs. Empty results mean no verified records have been added.</p>
    {error && <p role="alert" className="border border-red-500 p-3 text-red-400">{error}</p>}
    <section className="bg-surface border border-borderDark p-5 space-y-3"><h2 className="text-xl font-bold">Register an official CMS document</h2><form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); run('/medicare/register', { kind, cmsId, url, jurisdiction: kind === 'NCD' ? undefined : jurisdiction }); }}><select value={kind} onChange={e => setKind(e.target.value)} className="bg-pitch border p-2">{['NCD','LCD','ARTICLE'].map(k => <option key={k}>{k}</option>)}</select><input required value={cmsId} onChange={e => setCmsId(e.target.value)} placeholder="CMS ID" className="bg-pitch border p-2"/><input required type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="Official CMS URL" className="bg-pitch border p-2 min-w-64 flex-1"/>{kind !== 'NCD' && <input required value={jurisdiction} onChange={e => setJurisdiction(e.target.value)} placeholder="Jurisdiction" className="bg-pitch border p-2"/>}<button className="bg-neon-yellow text-black px-4">Retrieve</button></form>{(data.medicare || []).map(m => <div key={m._id} className="border-t border-borderDark pt-2">{m.kind} {m.cmsId} · {m.jurisdiction || 'National'} · {m.status} · <a className="underline" href={m.sourceUrl} target="_blank" rel="noreferrer">Source</a></div>)}</section>
    <section className="bg-surface border border-borderDark p-5 space-y-3"><h2 className="text-xl font-bold">Canonical services</h2><form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); run('/services', { name, codes: codes.split(',').map(s => s.trim()).filter(Boolean), provenance: 'Admin entry' }); }}><input required value={name} onChange={e => setName(e.target.value)} placeholder="Service name" className="bg-pitch border p-2 flex-1"/><input value={codes} onChange={e => setCodes(e.target.value)} placeholder="Code references, comma separated" className="bg-pitch border p-2 flex-1"/><button className="bg-neon-yellow text-black px-4">Add draft</button></form>{(data.services || []).map(s => <div key={s._id} className="border-t border-borderDark pt-2 flex gap-3">{s.name} · {s.codes.join(', ')} · {s.status}{s.status === 'DRAFT' && <button className="underline" onClick={() => run(`/services/${s._id}/approve`)}>Approve mapping</button>}<button className="underline" onClick={() => run(`/services/${s._id}/compare`)}>Compare</button></div>)}</section>
    {['normalized','comparisons','variations','insights','datasets','evaluations'].map(key => <section key={key} className="bg-surface border border-borderDark p-5"><h2 className="text-xl font-bold capitalize mb-2">{key}</h2>{key === 'datasets' && <form className="flex flex-wrap gap-2 mb-3" onSubmit={e => { e.preventDefault(); run('/datasets', { name: datasetName, version: datasetVersion }); }}><input required value={datasetName} onChange={e => setDatasetName(e.target.value)} placeholder="Dataset name" className="bg-pitch border p-2"/><input required value={datasetVersion} onChange={e => setDatasetVersion(e.target.value)} placeholder="Dataset version" className="bg-pitch border p-2"/><button className="bg-neon-yellow text-black px-3">Create draft</button></form>}{(data[key] || []).length ? data[key].map(item => <div key={item._id} className="border-t border-borderDark py-2">{key === 'datasets' && <button onClick={() => exportDataset(item._id)} className="underline text-sm mb-2">Export annotation JSON</button>}<pre className="text-xs overflow-auto whitespace-pre-wrap">{JSON.stringify(item, null, 2)}</pre></div>) : <p className="text-textMuted">No records</p>}</section>)}
  </div>;
}
