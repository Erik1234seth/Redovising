'use client';

import { Fragment, Suspense, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import type { Bokforingsar } from '@/lib/bokforingsar';
import { delar } from '@/lib/huvudbok';
import { byggRapport, fmtCell, sokRader, type RapportId, type Rapporttabell, type Tabellrad } from '@/lib/rapporter';
import { createClient } from '@/lib/supabase';

/**
 * Kundens rapporter på en sida: rapporten väljs till vänster, året och perioden
 * följer med när man byter. Året hämtas en gång (/api/rapporter/bokforing) och
 * rapporterna räknas här ur det (@/lib/rapporter). ?r= är rapporten som visas.
 */

const RAPPORTER: { id: RapportId; namn: string; om: string }[] = [
  { id: 'resultat', namn: 'Resultatrapport', om: 'Intäkter och kostnader' },
  { id: 'balans', namn: 'Balansrapport', om: 'Vad firman äger och är skyldig' },
  { id: 'moms', namn: 'Momsrapport', om: 'Moms att betala eller få tillbaka' },
  { id: 'huvudbok', namn: 'Huvudbok', om: 'Alla konton. Tryck på ett konto för att se händelserna' },
  { id: 'verifikationer', namn: 'Verifikationslista', om: 'Allt vi bokfört. Tryck på en rad för att se kontona' },
  { id: 'ne', namn: 'NE-bilaga', om: 'Firmans bilaga till din deklaration' },
];

async function hamta(ar: string | null): Promise<Bokforingsar> {
  const { data } = await createClient().auth.getSession();
  const res = await fetch(`/api/rapporter/bokforing${ar ? `?ar=${ar}` : ''}`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Rapporten gick inte att hämta. Försök igen.');
  return res.json();
}

export default function RapporterPage() {
  return <Suspense><Rapporter /></Suspense>;
}

function Rapporter() {
  const router = useRouter();
  const pathname = usePathname();
  const { profile } = useAuth();
  const r = useSearchParams().get('r');
  const rapport = RAPPORTER.find((x) => x.id === r) ?? RAPPORTER[0];

  const [ar, setAr] = useState<string | null>(null);
  const [data, setData] = useState<Bokforingsar | null>(null);
  const [fel, setFel] = useState<string | null>(null);
  const [forsok, setForsok] = useState(0);
  const [delId, setDelId] = useState('ar');
  const [sok, setSok] = useState('');

  useEffect(() => {
    let aktuell = true;
    setFel(null);
    hamta(ar).then((d) => { if (aktuell) setData(d); }).catch((e: Error) => { if (aktuell) setFel(e.message); });
    return () => { aktuell = false; };
  }, [ar, forsok]);

  // Medan ett annat år hämtas ska inte det förra årets siffror stå kvar
  const visat = data && (!ar || !data.ar || data.ar.id === ar) ? data : null;
  const perioder = useMemo(() => {
    const idag = new Date().toISOString().slice(0, 10);
    return visat?.ar ? delar(visat.ar).filter((p) => p.id === 'ar' || p.fran <= idag) : [];
  }, [visat]);
  const del = perioder.find((p) => p.id === delId) ?? perioder[0];
  const tabell = useMemo(() => (visat?.ar && del ? byggRapport(rapport.id, visat, del) : null), [visat, del, rapport.id]);
  const rader = tabell && rapport.id === 'verifikationer' ? sokRader(tabell.rader, sok) : tabell?.rader ?? [];

  const arnamn = visat?.ar?.namn.replace(' (förlängt)', '') ?? '';
  const periodnamn = !del ? '' : rapport.id === 'ne' ? visat!.ar!.tom.slice(0, 4) : del.id === 'ar' ? `Hela ${arnamn}` : del.namn[0].toUpperCase() + del.namn.slice(1);

  const laddaNer = async () => {
    if (!tabell) return;
    const { exportRapportPDF } = await import('@/lib/pdf');
    exportRapportPDF(rapport.namn, periodnamn, { ...tabell, rader }, profile?.company_name?.trim() || profile?.full_name?.trim() || '');
  };

  const val = 'h-10 px-3 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg';
  return (
    <div className="h-full overflow-auto bg-slate-50">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8">
        <h1 className="text-3xl font-extrabold text-slate-800 tracking-tight">Rapporter</h1>
        <div className="mt-6 flex flex-col md:flex-row gap-6 items-start">
          <nav aria-label="Rapporter" className="w-full md:w-52 flex-shrink-0 grid grid-cols-2 md:grid-cols-1 gap-1">
            {RAPPORTER.map((x) => (
              <button key={x.id} onClick={() => router.replace(`${pathname}?r=${x.id}`, { scroll: false })} aria-current={x.id === rapport.id ? 'page' : undefined}
                className={`text-left px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${x.id === rapport.id ? 'bg-brand-navy text-white' : 'text-slate-600 hover:bg-slate-200/60'}`}>
                {x.namn}
              </button>
            ))}
          </nav>

          <section className="w-full flex-1 min-w-0 bg-white rounded-2xl border border-slate-200 p-4 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <div className="flex-1 min-w-[12rem]">
                <h2 className="text-lg font-bold text-slate-800">{rapport.namn}</h2>
                <p className="text-sm text-slate-500">{rapport.om}</p>
              </div>
              {visat?.ar && (
                <>
                  <select aria-label="År" value={visat.ar.id} onChange={(e) => { setAr(e.target.value); setDelId('ar'); }} className={val}>
                    {visat.arlista.map((p) => <option key={p.id} value={p.id}>{p.namn.replace(' (förlängt)', '')}</option>)}
                  </select>
                  {rapport.id !== 'ne' && (
                    <select aria-label="Period" value={del?.id} onChange={(e) => setDelId(e.target.value)} className={val}>
                      {perioder.map((p) => <option key={p.id} value={p.id}>{p.id === 'ar' ? 'Hela året' : p.namn[0].toUpperCase() + p.namn.slice(1)}</option>)}
                    </select>
                  )}
                  {rader.length > 0 && <button onClick={laddaNer} className={`${val} hover:bg-slate-50 transition-colors`}>Ladda ner PDF</button>}
                </>
              )}
            </div>

            {rapport.id === 'verifikationer' && !!tabell?.rader.length && (
              <input value={sok} onChange={(e) => setSok(e.target.value)} aria-label="Sök verifikation" placeholder="Sök text, belopp eller datum"
                className="w-full h-10 px-3 mb-3 text-sm text-slate-800 border border-slate-200 rounded-lg placeholder:text-slate-400" />
            )}

            {fel ? (
              <Besked text={fel}><button onClick={() => setForsok((n) => n + 1)} className={`${val} mt-4`}>Försök igen</button></Besked>
            ) : !visat ? (
              <div role="status" aria-label="Hämtar rapporten" className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" /></div>
            ) : !visat.ar ? (
              <Besked text="Inget är bokfört än. När vi bokfört dina underlag syns rapporterna här." />
            ) : rapport.id === 'ne' && !visat.ne ? (
              <Besked rubrik={`Kommer när bokslutet för ${visat.ar.tom.slice(0, 4)} är klart`} text="Vi gör klart bokslutet och lämnar in NE-bilagan. Sedan finns den här." />
            ) : !rader.length ? (
              <Besked text={sok.trim() && rapport.id === 'verifikationer' ? `Inget matchar "${sok.trim()}".` : rapport.id === 'moms' ? 'Ingen moms är bokförd den här perioden.' : 'Inget är bokfört den här perioden.'} />
            ) : (
              <>
                <Tabell key={`${rapport.id}|${visat.ar.id}`} tabell={tabell!} rader={rader} />
                {tabell!.noter.map((n) => <p key={n} className="mt-4 rounded-xl px-4 py-3 text-sm text-slate-600 bg-brand-skySurface">{n}</p>)}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Besked({ rubrik, text, children }: { rubrik?: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="py-12 text-center">
      {rubrik && <p className="font-semibold text-slate-800 mb-1">{rubrik}</p>}
      <p className="text-sm text-slate-500">{text}</p>
      {children}
    </div>
  );
}

function Tabell({ tabell, rader }: { tabell: Rapporttabell; rader: Tabellrad[] }) {
  const [oppna, setOppna] = useState<Set<string>>(new Set());
  const vaxla = (id: string) => setOppna((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  // På mobilen får två belopp plats bredvid texten, och då är det ingående som kan undvaras
  const smal = (i: number) => (tabell.kolumner.length > 2 && i === 0 ? 'hidden sm:table-cell' : '');
  const gar = rader.some((r) => r.under?.length);
  const celler = (r: Tabellrad) => r.v.map((x, i) => (
    <td key={i} className={`py-2 pl-2 sm:pl-4 text-right tabular-nums whitespace-nowrap ${smal(i)} ${typeof x === 'number' && Math.abs(x) < (tabell.oren ? 0.005 : 0.5) ? 'text-slate-300' : ''}`}>{fmtCell(x, tabell.oren)}</td>
  ));
  const namn = (r: Tabellrad) => (
    <span className="flex flex-wrap sm:flex-nowrap gap-x-2.5">
      {r.kod && <span className="text-slate-400 tabular-nums font-normal whitespace-nowrap">{r.kod}</span>}<span>{r.namn}</span>
    </span>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500">
            <th scope="col" className="text-left font-medium pb-2"><span className="sr-only">Post</span></th>
            {tabell.kolumner.map((k, i) => <th key={k} scope="col" className={`text-right font-medium pb-2 pl-2 sm:pl-4 whitespace-nowrap ${smal(i)}`}>{k}</th>)}
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => {
            if (r.slag === 'rubrik') return <tr key={r.id}><th scope="colgroup" colSpan={tabell.kolumner.length + 1} className="text-left font-semibold text-slate-800 pt-6 pb-1.5">{r.namn}</th></tr>;
            const oppen = oppna.has(r.id);
            return (
              <Fragment key={r.id}>
                <tr className={r.slag === 'summa' ? 'border-t border-slate-300 font-semibold text-slate-800' : 'border-t border-slate-100 text-slate-700'}>
                  <td className="py-2 min-w-[7rem] [overflow-wrap:anywhere]">
                    {r.under?.length ? (
                      <button onClick={() => vaxla(r.id)} aria-expanded={oppen} className="flex gap-2.5 text-left hover:text-brand-blue">
                        <span aria-hidden="true" className="w-2 flex-shrink-0 leading-5 text-slate-400 text-[10px]">{oppen ? '▾' : '▸'}</span>{namn(r)}
                      </button>
                    ) : <div className="flex gap-2.5">{gar && <span className="w-2 flex-shrink-0" />}{namn(r)}</div>}
                  </td>
                  {celler(r)}
                </tr>
                {oppen && r.under!.map((u) => (
                  <tr key={u.id} className="text-xs text-slate-500 bg-slate-50">
                    <td className="py-1.5 pl-[18px] [overflow-wrap:anywhere]">{namn(u)}</td>
                    {celler(u)}
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
