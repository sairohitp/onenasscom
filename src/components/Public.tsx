import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api';
import { ExternalLink, Search } from '../icons';
import { linkClick, Me, plural, shortDate } from '../lib';
import { Frame } from './Portal';

const SECTION_LABEL: Record<string, string> = { campaigns: 'Challenge', programs: 'Program', forms: 'Survey' };

/** Public front page: open calls and published repositories. No sign-in needed. */
export function PublicHome({ me }: { me: Me | null }) {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/api/public/home').then(setD).catch(e => setError(e.message)); }, []);
  return (
    <Frame me={me}>
      <div class="public">
        <header class="home-hero"><h1>Grants, industry use cases and open calls for startups</h1>
          <p class="muted">Search government schemes, browse problem statements from industry, and apply to Nasscom programs and challenges.</p></header>
        {error ? <p class="notice error">{error}</p> : !d ? <div class="skeleton-rows"><i /><i /><i /></div> : <>
          {!!d.repositories.length && <div class="quick">
            {d.repositories.map((r: any) => <a key={r.key} class="quick-card" href={`/r/${r.key}`} onClick={e => linkClick(e, `/r/${r.key}`)}>
              <b>{r.name}</b><span class="muted small">{r.description}</span><span class="small">{plural(r.count, 'entry', 'entries')}</span></a>)}
          </div>}
          <section class="panel"><h2>Open calls</h2>
            {!d.calls.length ? <p class="muted">No open calls right now. Check back soon.</p> : <ul class="rows">
              {d.calls.map((c: any) => <li key={c.key}><a class="row-link" href={`/apply/${c.key}`} onClick={e => linkClick(e, `/apply/${c.key}`)}>
                <span class="chip">{SECTION_LABEL[c.section] || 'Program'}</span><b class="truncate grow">{c.name}</b><span class="muted small">{c.section === 'forms' ? 'Respond' : 'Apply'}</span></a></li>)}
            </ul>}
          </section>
        </>}
      </div>
    </Frame>
  );
}

const show = (f: any, v: any) => v == null || v === '' ? null : Array.isArray(v) ? v.join(', ') : f.type === 'date' ? shortDate(v) : f.type === 'checkbox' ? (v ? 'Yes' : 'No') : f.type === 'number' ? Number(v).toLocaleString('en-IN') : String(v);

/** One published repository: search, filter by its choice fields, open an entry. */
export function PublicCatalog({ catalogKey, me }: { catalogKey: string; me: Me | null }) {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { api(`/api/public/r/${catalogKey}`).then(setD).catch(e => setError(e.message)); }, [catalogKey]);

  const facets = d ? d.fields.filter((f: any) => (f.type === 'select' || f.type === 'multiselect') && f.options?.choices?.length) : [];
  const cols = d ? d.fields.filter((f: any) => f.type !== 'longtext' && f.type !== 'url').slice(0, 4) : [];
  const rows = useMemo(() => {
    if (!d) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return d.items.filter((i: any) => {
      for (const [k, v] of Object.entries(filters)) {
        if (!v) continue;
        const x = k === '_status' ? i.status : i.data[k];
        if (Array.isArray(x) ? !x.includes(v) : x !== v) return false;
      }
      if (!words.length) return true;
      const hay = (i.title + ' ' + Object.values(i.data).flat().join(' ')).toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [d, q, filters]);

  return (
    <Frame me={me}>
      <div class="public">
        {error ? <article class="portal-card"><h1>Not found</h1><p class="muted">This page is not published.</p></article> : !d ? <div class="skeleton-rows"><i /><i /><i /></div> : <>
          <header><h1>{d.name}</h1><p class="muted">{d.description}</p></header>
          <div class="subbar public-filters">
            <label class="filter grow"><Search size={14} /><input type="search" placeholder={`Search ${plural(d.items.length, 'entry', 'entries')}`} value={q} onInput={e => setQ(e.currentTarget.value)} aria-label="Search" /></label>
            <select aria-label="Status" value={filters._status || ''} onChange={e => setFilters({ ...filters, _status: e.currentTarget.value })}>
              <option value="">Any status</option>{[...new Set(d.items.map((i: any) => i.status))].map((s: any) => <option key={s}>{s}</option>)}</select>
            {facets.map((f: any) => <select key={f.key} aria-label={f.label} value={filters[f.key] || ''} onChange={e => setFilters({ ...filters, [f.key]: e.currentTarget.value })}>
              <option value="">Any {f.label.toLowerCase()}</option>{f.options.choices.map((c: string) => <option key={c}>{c}</option>)}</select>)}
          </div>
          <p class="muted small">{rows.length.toLocaleString('en-IN')} shown</p>
          <ul class="catalog">
            {rows.map((i: any) => (
              <li key={i.id} class="panel">
                <button class="link-btn catalog-head" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>
                  <b>{i.title}</b><span class="chip">{i.status}</span>
                </button>
                <div class="chips">{cols.map((f: any) => show(f, i.data[f.key]) && <span class="chip" key={f.key} title={f.label}>{show(f, i.data[f.key])}</span>)}</div>
                {open === i.id && <dl class="answers">
                  {d.fields.map((f: any) => show(f, i.data[f.key]) && <div key={f.key}><dt>{f.label}</dt><dd class="pre">{f.type === 'url'
                    ? <a href={i.data[f.key]} target="_blank" rel="noopener noreferrer nofollow">{i.data[f.key]} <ExternalLink size={12} /></a> : show(f, i.data[f.key])}</dd></div>)}
                  <div><dt>Last updated</dt><dd>{shortDate(new Date(i.updated_at).toISOString().slice(0, 10))}</dd></div>
                </dl>}
              </li>
            ))}
          </ul>
        </>}
      </div>
    </Frame>
  );
}
