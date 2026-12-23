'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import type { Handelse, KontoData, LeverantorData, Post, RegelData, Slag } from '@/lib/regelverk';
import { SLAGNAMN, postnamn } from './_regelverk';

/** Listan och historiken över regler, konton och leverantörer: på sidan Regelverk och i rutorna i Flöde. */

const KLASSER: Record<string, string> = {
  '1': 'Tillgångar', '2': 'Eget kapital och skulder', '3': 'Intäkter', '4': 'Varor och material',
  '5': 'Övriga externa kostnader', '6': 'Övriga externa kostnader', '7': 'Personal och avskrivningar', '8': 'Finansiella poster',
};

const passar = (text: string, sok: string) => sok.toLowerCase().split(/\s+/).every((o) => text.toLowerCase().includes(o));
const allText = (p: Post) => [p.slag === 'leverantor' ? '' : p.nyckel, ...Object.values(p.data).flat()].join(' ');
/** Posterna av en sort som matchar sökningen, i den ordning de visas. */
export const sokPoster = (poster: Post[], slag: Slag, sok: string) => poster.filter((p) => p.slag === slag && passar(allText(p), sok.trim()))
  .sort((a, b) => (a.slag === 'leverantor' && b.slag === 'leverantor' ? a.data.namn.localeCompare(b.data.namn, 'sv') : 0));
/** Rubriken raden står under. Reglerna står i nummerordning, så samma kategori kan komma igen. */
const grupp = (p: Post) => (p.slag === 'regel' ? p.data.kategori : p.slag === 'konto' ? KLASSER[p.nyckel[0]] ?? '' : '');

export function Postlista({ poster, onOppna }: { poster: Post[]; onOppna: (nyckel: string) => void }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
      {poster.map((p, i) => {
        const g = grupp(p);
        const [rubrik, text] = p.slag === 'regel' ? [p.data.villkor, p.data.regel] : p.slag === 'konto' ? [p.data.namn, p.data.beskrivning] : [p.data.namn, p.data.instruktion];
        return (
          <Fragment key={p.nyckel}>
            {g && (i === 0 || grupp(poster[i - 1]) !== g) && <p className="px-4 py-1.5 text-xs font-medium text-slate-500 bg-slate-50">{g}</p>}
            <button onClick={() => onOppna(p.nyckel)} className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex gap-4 items-baseline">
              {p.slag !== 'leverantor' && <span className={`text-xs tabular-nums text-slate-500 shrink-0 ${p.slag === 'konto' ? 'w-10' : 'w-16'}`}>{p.nyckel}</span>}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{rubrik}</span>
                <span className="text-sm text-slate-600 line-clamp-2">{text}</span>
              </span>
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

const TID = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const FALTNAMN: Record<string, string> = {
  kategori: 'Kategori', villkor: 'När gäller regeln?', regel: 'Vad ska AI:n göra?', namn: 'Namn', beskrivning: 'När ska kontot användas?',
  nummer: 'Organisationsnummer eller VAT-nummer', land: 'Land', instruktion: 'Hur ska fakturorna bokföras?', regler: 'Regler det bygger på',
};
const varde = (d: RegelData | KontoData | LeverantorData | null, f: string) => {
  const v = (d as unknown as Record<string, unknown> | null)?.[f];
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
};

export function HistorikLista({ onAndrad, sok, slag }: { onAndrad: () => void; sok: string; /** Bara ändringar av den sorten. */ slag?: Slag }) {
  const [historik, setHistorik] = useState<Handelse[] | null>(null);
  const [oppen, setOppen] = useState<number | null>(null);
  const [angrar, setAngrar] = useState(false);
  const [fel, setFel] = useState('');
  const ladda = useCallback(async () => {
    try {
      const d = await (await fetch('/api/admin/regelverk?historik=1')).json();
      if (d.error) throw new Error(d.error);
      setHistorik(d.historik);
    } catch (err) { setFel(err instanceof Error ? err.message : String(err)); }
  }, []);
  useEffect(() => { ladda(); }, [ladda]);

  async function angra(id: number) {
    setAngrar(true);
    setFel('');
    try {
      const res = await fetch('/api/admin/regelverk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ angra: id }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Det gick inte att ångra');
      setOppen(null);
      await ladda();
      onAndrad();
    } catch (err) { setFel(err instanceof Error ? err.message : String(err)); } finally { setAngrar(false); }
  }

  if (!historik) return <p className={`text-sm ${fel ? 'text-red-600' : 'text-slate-500'}`}>{fel || 'Laddar…'}</p>;
  if (!historik.length) return <p className="text-sm text-slate-500">Inget har ändrats än.</p>;
  /** Den senaste ändringen av varje post ångras; för en äldre läggs texten före den tillbaka. */
  const senaste = new Map<string, number>();
  for (const h of historik) if (!senaste.has(`${h.slag}|${h.nyckel}`)) senaste.set(`${h.slag}|${h.nyckel}`, h.id);
  const arSenast = (h: Handelse) => senaste.get(`${h.slag}|${h.nyckel}`) === h.id;
  const rader = historik.filter((h) => (!slag || h.slag === slag) && passar([postnamn(h.slag, h.nyckel, h.efter ?? h.fore), ...[h.fore, h.efter].flatMap((d) => Object.values(d ?? {}).flat())].join(' '), sok));
  if (!rader.length) return <p className="text-sm text-slate-500">{sok ? 'Inget matchar sökningen.' : 'Inget har ändrats än.'}</p>;

  return (
    <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
      {rader.map((h) => {
        const falt = Object.keys(FALTNAMN).filter((f) => varde(h.fore, f) !== varde(h.efter, f));
        return (
          <li key={h.id}>
            <button onClick={() => { setOppen(oppen === h.id ? null : h.id); setFel(''); }} aria-expanded={oppen === h.id}
              className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex flex-wrap gap-x-4 gap-y-0.5 items-baseline">
              <span className="text-xs text-slate-500 tabular-nums w-36 shrink-0">{TID.format(new Date(h.at))}</span>
              <span className="text-sm text-slate-900 min-w-0 flex-1">{SLAGNAMN[h.slag].en} {postnamn(h.slag, h.nyckel, h.efter ?? h.fore)}</span>
              <span className="text-xs text-slate-500">{!h.fore ? 'Tillagd' : !h.efter ? 'Borttagen' : 'Ändrad'}</span>
            </button>
            {oppen === h.id && (
              <div className="px-4 pb-4 space-y-3 text-sm">
                {falt.map((f) => (
                  <div key={f}>
                    <p className="text-xs font-medium text-slate-500 mb-1">{FALTNAMN[f]}</p>
                    <div className={h.fore && h.efter ? 'grid gap-3 md:grid-cols-2' : ''}>
                      {h.fore && <div className="rounded-lg bg-slate-50 px-3 py-2 text-slate-600 whitespace-pre-line"><span className="block text-xs text-slate-400">Före</span>{varde(h.fore, f) || '—'}</div>}
                      {h.efter && <div className="rounded-lg bg-blue-50 px-3 py-2 text-slate-800 whitespace-pre-line"><span className="block text-xs text-slate-400">Efter</span>{varde(h.efter, f) || '—'}</div>}
                    </div>
                  </div>
                ))}
                {fel && <p className="text-red-600">{fel}</p>}
                {(h.fore || arSenast(h)) && (
                  <button onClick={() => angra(h.id)} disabled={angrar} className="border border-slate-300 hover:border-slate-400 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-lg disabled:opacity-40">
                    {angrar ? 'Sparar…' : arSenast(h) ? 'Ångra ändringen' : 'Använd texten före'}
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
