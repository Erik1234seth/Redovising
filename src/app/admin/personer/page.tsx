'use client';

import { useState, useEffect, useMemo, Fragment } from 'react';
import Link from 'next/link';
import type { Person } from '@/lib/admin-types';
import { STAGES, REDOVISNINGSMETODER, shortDate } from '../_pipeline';
import DeletePerson from '../_delete-person';
import { formatPhone } from '@/lib/sms/phone';
import { harTraff, useNummersok } from '../_nummersok';

type Filter = 'alla' | 'prospekt' | 'kunder';

/**
 * Bokföringsmetoden i ett ord. Saknas den syns ingenting — raden ska inte
 * påstå något om den som ingen tagit ställning till än.
 */
function MetodBadge({ value }: { value: Person['redovisningsmetod'] }) {
  const m = REDOVISNINGSMETODER.find((x) => x.value === value);
  if (!m) return null;
  return (
    <span
      title={`Bokföringsmetod: ${m.label}`}
      className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 shrink-0"
    >
      {m.short}
    </span>
  );
}

function StageDots({ stage }: { stage: number | null }) {
  if (!stage) return <span className="text-slate-400 text-xs">—</span>;
  return (
    <div className="flex items-center gap-1" title={STAGES[stage - 1]?.label}>
      {STAGES.map((s) => (
        <span
          key={s.step}
          className={`w-1.5 h-1.5 rounded-full ${s.step <= stage ? 'bg-blue-600' : 'bg-slate-100'}`}
        />
      ))}
    </div>
  );
}

export default function PeoplePage() {
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('alla');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<Person[] | null>(null);

  const load = () => {
    setLoading(true);
    fetch('/api/admin/people')
      .then((r) => r.json())
      .then((data) => {
        if (data.error) setError(data.error);
        else { setPeople(data.people ?? []); setError(''); }
        setLoading(false);
      })
      .catch(() => { setError('Kunde inte hämta personerna'); setLoading(false); });
  };

  useEffect(load, []);
  const { traffar, status } = useNummersok(query);

  /** Sökningen gäller oavsett flik — antalen på flikarna ska följa den. */
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) =>
      harTraff(p.profileIds, traffar) || [p.name, p.email, p.phone, p.company, p.source].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [people, query, traffar]);

  const counts = useMemo(() => ({
    alla: found.length,
    prospekt: found.filter((p) => !p.isCustomer).length,
    kunder: found.filter((p) => p.isCustomer).length,
  }), [found]);

  // I "alla" ligger kunderna först och prospekten sedan, med en rubrik emellan.
  // Sorteringen är stabil, så ordningen inom varje grupp är den API:t gav —
  // senaste aktivitet först.
  const visible = useMemo(() => {
    if (filter === 'kunder') return found.filter((p) => p.isCustomer);
    if (filter === 'prospekt') return found.filter((p) => !p.isCustomer);
    return [...found].sort((a, b) => Number(b.isCustomer) - Number(a.isCustomer));
  }, [found, filter]);

  /** Rubrikraderna dyker bara upp när båda sorterna visas samtidigt. */
  const grouped = filter === 'alla' && counts.kunder > 0 && counts.prospekt > 0;

  const toggle = (key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  // Markeringen följer med när man söker eller byter filter — den som väljer ut
  // fem rader och sedan skriver i sökrutan har inte ångrat sitt urval.
  const chosen = people.filter((p) => selected.has(p.key));
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.key));

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/admin/people', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    setSaving(false);
    if (data.error) { setError(data.error); return; }
    setAdding(false);
    setForm({ name: '', email: '', phone: '' });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Personer</h1>
          <p className="text-slate-600 mt-1 text-sm">
            {loading ? 'Laddar...' : `${visible.length} av ${people.length}`}
          </p>
        </div>
        <button
          onClick={() => setAdding(true)}
          className="px-4 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 rounded-xl text-sm font-medium transition"
        >
          + Lägg till
        </button>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-red-600 text-sm">{error}</div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Sök namn, mejl, telefon, personnummer eller org.nr" autoComplete="off"
          className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition text-sm"
        />
        <div className="flex gap-1 bg-slate-50 border border-slate-200 rounded-xl p-1">
          {(['alla', 'prospekt', 'kunder'] as Filter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition flex items-center gap-1.5 ${
                filter === f ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f}
              {/* Antalet gör flikarna till en översikt i sig — hur många kunder
                  vi har mot hur många som fortfarande är på väg in. */}
              <span className={filter === f ? 'text-white/70' : 'text-slate-400'}>
                {counts[f]}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
        {status ? <p role="status" className="text-center py-6 text-slate-600">{status}</p> : loading ? (
          <div className="text-center py-16 text-slate-600">Laddar...</div>
        ) : visible.length === 0 ? (
          <div className="text-center py-16 text-slate-600">
            {people.length === 0 ? 'Inga personer ännu' : 'Ingen träff'}
          </div>
        ) : (
          <>
          <div className="flex items-center gap-3 px-4 py-2 bg-white border-b border-slate-200">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={() => setSelected(allVisibleSelected
                ? new Set()
                : new Set(visible.map((p) => p.key)))}
              aria-label="Markera alla i listan"
              className="w-4 h-4 accent-blue-600 cursor-pointer"
            />
            <span className="text-slate-500 text-xs">
              {selected.size > 0 ? `${selected.size} valda` : 'Markera alla'}
            </span>
            {selected.size > 0 && (
              <button
                onClick={() => setDeleting(chosen)}
                className="ml-auto px-3 py-1 text-xs font-medium bg-red-500/15 hover:bg-red-500/30 text-red-600 rounded-lg transition"
              >
                Radera valda
              </button>
            )}
          </div>

          {visible.map((p, i) => (
            <Fragment key={p.key}>
            {/* Rubriken hängs på första raden i varje grupp. Listan delar sig
                därmed utan att behöva renderas i två omgångar, och kryssrutan
                "markera alla" fortsätter gälla allt som visas. */}
            {grouped && (i === 0 || visible[i - 1].isCustomer !== p.isCustomer) && (
              <div className="flex items-baseline gap-2 px-4 py-2 bg-white border-b border-slate-200">
                <span className="text-slate-700 text-[11px] font-semibold uppercase tracking-widest">
                  {p.isCustomer ? 'Kunder' : 'Prospekt'}
                </span>
                <span className="text-slate-400 text-[11px]">
                  {p.isCustomer ? counts.kunder : counts.prospekt}
                </span>
              </div>
            )}
            {/* Kryssrutan och papperskorgen ligger utanför länken — interaktiva
                element inuti en <a> går varken att klicka på i lugn och ro
                eller att nå med tangentbordet. */}
            <div
              className={`flex items-center border-b border-slate-200 last:border-0 group transition-colors border-l-2 ${
                p.issues.length > 0 ? 'border-l-red-500' : 'border-l-transparent'
              } ${
                selected.has(p.key) ? 'bg-blue-50' : p.issues.length > 0 ? 'bg-red-500/5 hover:bg-red-500/10' : 'hover:bg-slate-50'
              }`}
            >
            <label className="pl-4 pr-2 py-3 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={selected.has(p.key)}
                onChange={() => toggle(p.key)}
                aria-label={`Markera ${p.name || p.email || p.phone || 'personen'}`}
                className="w-4 h-4 accent-blue-600 cursor-pointer"
              />
            </label>

            <Link
              href={`/admin/person/${encodeURIComponent(p.key)}`}
              className="flex items-center gap-4 flex-1 min-w-0 py-3 pr-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-slate-900 font-medium text-sm truncate">
                    {p.name || p.email || (p.phone ? formatPhone(p.phone) : '—')}
                  </span>
                  {p.isCustomer && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-green-500/20 text-green-600 shrink-0">Kund</span>
                  )}
                  {p.optedOut && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-500/20 text-red-600 shrink-0">Avreg</span>
                  )}
                  {p.issues.length > 0 && (
                    <span
                      title={p.issues.map((x) => `${x.what}: ${x.reason}`).join('\n')}
                      className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-500 text-white shrink-0 flex items-center gap-1"
                    >
                      ⚠ {p.issues.length === 1 ? 'Fel' : `${p.issues.length} fel`}
                    </span>
                  )}
                  <MetodBadge value={p.redovisningsmetod} />
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {[p.email, p.phone && formatPhone(p.phone), p.source].filter(Boolean).join(' · ') || '—'}
                </div>
              </div>

              <div className="hidden sm:flex items-center gap-2 text-[11px] shrink-0 w-20 justify-end">
                {p.emailCount > 0 && <span className="text-blue-600">✉ {p.emailCount}</span>}
                {p.smsCount > 0 && <span className="text-green-600">💬 {p.smsCount}</span>}
              </div>

              <div className="shrink-0 w-16 flex justify-center"><StageDots stage={p.stage} /></div>

              <div className="text-slate-500 text-[11px] shrink-0 w-14 text-right">
                {shortDate(p.lastActivity)}
              </div>

              {/* Startstegen klara. Den som inte är klar får ingen markering alls. */}
              <div className="shrink-0 w-5 flex justify-end">
                {p.startKlar && (
                  <svg
                    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                    className="w-4 h-4 text-green-600"
                    role="img"
                    aria-label="Startstegen klara"
                  >
                    <title>Startstegen klara: ombud, startår, momsperiod och bokföringsmetod</title>
                    <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </div>
            </Link>

            <button
              onClick={() => setDeleting([p])}
              title="Radera personen"
              aria-label={`Radera ${p.name || p.email || p.phone || 'personen'}`}
              className="mr-3 w-7 h-7 shrink-0 flex items-center justify-center rounded-lg text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-red-500/20 hover:text-red-600 transition"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                <path d="M3 6h18M8 6V4h8v2m-9 0v14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            </div>
            </Fragment>
          ))}
          </>
        )}
      </div>

      {deleting && (
        <DeletePerson
          people={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => { setDeleting(null); setSelected(new Set()); load(); }}
        />
      )}

      {adding && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-sm">
            <h2 className="text-lg font-bold text-slate-900 mb-5">Lägg till person</h2>
            <div className="space-y-3">
              {([
                { key: 'name', label: 'Namn' },
                { key: 'email', label: 'Mejl' },
                { key: 'phone', label: 'Telefon' },
              ] as const).map(({ key, label }) => (
                <div key={key}>
                  <label className="block text-sm text-slate-700 mb-1">{label}</label>
                  <input
                    value={form[key]}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 text-slate-900 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition text-sm"
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setAdding(false)} className="flex-1 py-2.5 bg-slate-50 text-slate-700 hover:text-slate-900 rounded-xl transition text-sm font-medium">
                Avbryt
              </button>
              <button
                onClick={save}
                disabled={saving || !form.email.includes('@')}
                className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-blue-700 text-white font-bold rounded-xl transition text-sm disabled:opacity-50"
              >
                {saving ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
