'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Oversiktsrad } from '@/lib/bokslut/svar';
import { Forhandsvisning } from '../_forhandsvisning';

/**
 * Bokslut: vilka kunder som fått frågorna inför bokslutet, vilka som svarat,
 * och utskicket till flera på en gång (/api/admin/bokslutsfragor). Frågorna
 * och svaren för en kund ligger i bokslutsfliken på kundkortet.
 *
 * Mejlen skickas ett i taget härifrån. Stängs sidan mitt i har resten inte fått
 * något, och ingen kan få det två gånger: servern skickar bara en gång per kund.
 */

type Flik = 'inte' | 'vantar' | 'klara';
const FLIKAR: { id: Flik; namn: string; kort: string; tomt: string }[] = [
  { id: 'inte', namn: 'Inte skickat', kort: 'Ej skickat', tomt: 'Alla kunder har fått frågorna.' },
  { id: 'vantar', namn: 'Väntar på svar', kort: 'Väntar', tomt: 'Ingen kund har obesvarade frågor.' },
  { id: 'klara', namn: 'Har svarat', kort: 'Svarat', tomt: 'Ingen kund har svarat på allt än.' },
];
const flikFor = (k: Oversiktsrad): Flik => (!k.skickadAt ? 'inte' : k.svarade < k.antal ? 'vantar' : 'klara');

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' });
const kunder = (n: number) => (n === 1 ? 'en kund' : `${n} kunder`);
const vit = 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:border-slate-400 disabled:opacity-50';
const bla = 'rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40';

export default function BokslutSida() {
  const [data, setData] = useState<{ ar: number; kunder: Oversiktsrad[] } | null>(null);
  const [fel, setFel] = useState('');
  const [flik, setFlik] = useState<Flik>('inte');
  const [valda, setValda] = useState<Set<string>>(new Set());
  const [bekrafta, setBekrafta] = useState(false);
  const [visa, setVisa] = useState<string | null>(null);
  /** Utskicket som pågår eller nyss blev klart. */
  const [utskick, setUtskick] = useState<{ totalt: number; skickade: number; fel: Record<string, string>; pagar: boolean; avbrutet: boolean } | null>(null);
  const stopp = useRef(false);

  const ladda = useCallback(async (valj: boolean) => {
    try {
      const res = await fetch('/api/admin/bokslutsfragor');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
      setFel('');
      // De som inte har något att kolla är valda från början
      if (valj) setValda(new Set((json.kunder as Oversiktsrad[]).filter((k) => !k.skickadAt && !k.kolla.length && k.antal).map((k) => k.userId)));
    } catch (err) {
      setFel(err instanceof Error && err.message ? err.message : 'Kunderna gick inte att hämta.');
    }
  }, []);
  useEffect(() => { ladda(true); }, [ladda]);

  // Webbläsaren frågar innan sidan stängs mitt i ett utskick
  const pagar = !!utskick?.pagar;
  useEffect(() => {
    if (!pagar) return;
    const fraga = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', fraga);
    return () => window.removeEventListener('beforeunload', fraga);
  }, [pagar]);
  useEffect(() => () => { stopp.current = true; }, []);
  const stangVisa = useCallback(() => setVisa(null), []);

  const alla = data?.kunder ?? [];
  const attSkicka = alla.filter((k) => !k.skickadAt && valda.has(k.userId));
  const lista = alla.filter((k) => flikFor(k) === flik);
  const andra = (ids: string[], pa: boolean) => {
    setBekrafta(false);
    setValda((s) => { const n = new Set(s); for (const id of ids) if (pa) n.add(id); else n.delete(id); return n; });
  };

  async function skicka() {
    const ko = attSkicka;
    stopp.current = false;
    setBekrafta(false);
    setUtskick({ totalt: ko.length, skickade: 0, fel: {}, pagar: true, avbrutet: false });
    for (const k of ko) {
      if (stopp.current) break;
      let felet = '';
      try {
        const res = await fetch('/api/admin/bokslutsfragor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: k.userId }) });
        if (!res.ok) felet = (await res.json().catch(() => ({}))).error || 'Mejlet kunde inte skickas.';
      } catch {
        felet = 'Ingen kontakt med servern. Ladda om sidan för att se om mejlet gick iväg.';
      }
      if (felet) setUtskick((u) => u && { ...u, fel: { ...u.fel, [k.userId]: felet } });
      else {
        setUtskick((u) => u && { ...u, skickade: u.skickade + 1 });
        setData((d) => d && { ...d, kunder: d.kunder.map((x) => (x.userId === k.userId ? { ...x, skickadAt: new Date().toISOString() } : x)) });
      }
      andra([k.userId], false);
    }
    setUtskick((u) => u && { ...u, pagar: false, avbrutet: stopp.current });
    ladda(false);
  }

  if (!data) return fel ? <p className="text-sm text-red-600">{fel}</p> : <p className="text-sm text-slate-500">Räknar fram kundernas frågor…</p>;

  const aretSlut = new Date() >= new Date(data.ar + 1, 0, 1);
  const redo = lista.filter((k) => !k.kolla.length);
  const kolla = lista.filter((k) => k.kolla.length);
  const rad = (k: Oversiktsrad) => (
    <Rad key={k.userId} k={k} vald={valda.has(k.userId)} last={pagar} fel={utskick?.fel[k.userId]} onVal={flik === 'inte' ? (pa) => andra([k.userId], pa) : undefined} onVisa={() => setVisa(k.userId)} />
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold text-slate-900">Bokslut {data.ar}</h1>
        <div className="flex w-full gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:w-auto">
          {FLIKAR.map((f) => {
            const n = alla.filter((k) => flikFor(k) === f.id).length;
            return (
              <button key={f.id} type="button" aria-pressed={flik === f.id} onClick={() => setFlik(f.id)}
                className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-2 py-1.5 text-sm transition sm:flex-none sm:px-3 ${flik === f.id ? 'border-blue-200 bg-blue-50 font-medium text-blue-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
                <span className="sm:hidden">{f.kort}</span>
                <span className="hidden sm:inline">{f.namn}</span>
                <span className={`h-5 min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-bold leading-5 tabular-nums ${n ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-500'}`}>{n}</span>
              </button>
            );
          })}
        </div>
      </div>
      {fel && <p className="mb-3 text-sm text-red-600">{fel}</p>}

      {utskick && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800">
          <span className="mr-auto">
            {utskick.pagar ? `Skickar ${Math.min(utskick.skickade + Object.keys(utskick.fel).length + 1, utskick.totalt)} av ${utskick.totalt}. Låt sidan vara öppen.`
              : `${utskick.skickade} av ${utskick.totalt} mejl skickade.${utskick.avbrutet ? ' Du stoppade utskicket. Resten har inte fått något.' : ''}${Object.keys(utskick.fel).length ? ` ${Object.keys(utskick.fel).length} gick inte iväg, se listan.` : ''}`}
          </span>
          {utskick.pagar
            ? <button type="button" onClick={() => { stopp.current = true; }} className={vit}>Stoppa</button>
            : <button type="button" onClick={() => setUtskick(null)} className="text-slate-500 underline hover:text-slate-900">Stäng</button>}
        </div>
      )}

      {flik === 'inte' && lista.length > 0 && !pagar && (
        <div className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
          {bekrafta && attSkicka.length ? (
            <div className="flex flex-wrap items-center gap-3">
              <div className="mr-auto min-w-0 text-sm text-slate-800">
                <p className="font-semibold text-slate-900">Skicka mejlet till {kunder(attSkicka.length)} nu?</p>
                <p className="mt-0.5 text-slate-600">{attSkicka.map((k) => k.namn).join(', ')}</p>
                {!aretSlut && <p className="mt-1 text-amber-800">Året är inte slut än. Flera frågor gäller läget den 31 december, så vänta helst till januari.</p>}
              </div>
              <button type="button" onClick={() => setBekrafta(false)} className={vit}>Avbryt</button>
              <button type="button" onClick={skicka} className={bla}>Ja, skicka</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="mr-auto text-sm text-slate-700">{attSkicka.length ? `${attSkicka.length} av ${lista.length} valda` : 'Välj vilka som ska få mejlet'}</span>
              <button type="button" disabled={!attSkicka.length} onClick={() => setBekrafta(true)} className={bla}>Skicka frågorna{attSkicka.length ? ` till ${kunder(attSkicka.length)}` : ''}</button>
            </div>
          )}
        </div>
      )}

      {!lista.length ? (
        <p className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">{FLIKAR.find((f) => f.id === flik)!.tomt}</p>
      ) : flik !== 'inte' ? (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{lista.map(rad)}</ul>
      ) : (
        <div className="space-y-6">
          {redo.length > 0 && <Grupp rubrik="Klara att skicka" rader={redo} valda={valda} last={pagar} onAlla={andra}>{redo.map(rad)}</Grupp>}
          {kolla.length > 0 && <Grupp rubrik="Kolla först" rader={kolla} valda={valda} last={pagar} onAlla={andra}>{kolla.map(rad)}</Grupp>}
        </div>
      )}
      {visa && <Forhandsvisning userId={visa} onStang={stangVisa} bokslut />}
    </div>
  );
}

function Grupp({ rubrik, rader, valda, last, onAlla, children }: { rubrik: string; rader: Oversiktsrad[]; valda: Set<string>; last: boolean; onAlla: (ids: string[], pa: boolean) => void; children: React.ReactNode }) {
  const alla = rader.every((k) => valda.has(k.userId));
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">{rubrik} <span className="font-normal text-slate-500">{rader.length}</span></h2>
        <button type="button" disabled={last} onClick={() => onAlla(rader.map((k) => k.userId), !alla)} className="text-sm text-blue-700 hover:underline disabled:opacity-50">{alla ? 'Avmarkera alla' : 'Markera alla'}</button>
      </div>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{children}</ul>
    </section>
  );
}

function Rad({ k, vald, last, fel, onVal, onVisa }: { k: Oversiktsrad; vald: boolean; last: boolean; fel?: string; onVal?: (pa: boolean) => void; onVisa: () => void }) {
  const sant = k.skickadAt && [
    `Skickat ${DAG.format(new Date(k.skickadAt))}`,
    k.paminnelser && (k.paminnelser === 1 ? 'en påminnelse' : `${k.paminnelser} påminnelser`),
  ].filter(Boolean).join(', ');
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      {onVal && <input type="checkbox" checked={vald} disabled={last || !k.antal || !k.epost} onChange={(e) => onVal(e.target.checked)} aria-label={`Skicka till ${k.namn}`} className="h-4 w-4 shrink-0 accent-blue-600" />}
      <div className="mr-auto min-w-0">
        <Link href={`/admin/person/${k.userId}#bokslut`} className="text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline">{k.namn}</Link>
        {k.foretag && k.foretag !== k.namn && <span className="ml-2 text-sm text-slate-500">{k.foretag}</span>}
        {fel ? <p className="text-sm text-red-700">{fel}</p>
          : sant ? <p className="text-sm text-slate-500">{sant}</p>
            : k.kolla.length > 0 && <p className="text-sm text-amber-800">{k.kolla.join(', ')}</p>}
      </div>
      <div className="shrink-0 text-right text-sm tabular-nums">
        <p className="text-slate-700">{k.skickadAt ? `${k.svarade} av ${k.antal} svar` : `${k.antal} frågor`}</p>
        {k.attLasa > 0 && <p className="text-amber-800">{k.attLasa === 1 ? 'Ett svar' : `${k.attLasa} svar`} att läsa</p>}
      </div>
      {!k.skickadAt && <button type="button" onClick={onVisa} disabled={!k.antal} className="shrink-0 text-sm text-slate-500 underline hover:text-slate-900 disabled:opacity-40">Visa</button>}
    </li>
  );
}
