'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { REGELARK_URL } from '@/lib/regelark-id';
import { useSearchParams } from 'next/navigation';
import type { Slag } from '@/lib/regelverk';
import { RegelverkRuta, SLAGNAMN, useRegelverk } from '../_regelverk';
import { HistorikLista, Postlista, sokPoster } from '../_regelverk-lista';

/**
 * Regelverket som Flöde bokför efter: regler, konton och leverantörer. Klick på
 * en rad öppnar den för ändring. Allt som ändras står under Historik och går
 * att ångra där.
 */

type Flik = 'regler' | 'konton' | 'leverantorer' | 'historik';
const FLIKAR: { id: Flik; namn: string; slag?: Slag }[] = [
  { id: 'regler', namn: 'Regler', slag: 'regel' },
  { id: 'konton', namn: 'Konton', slag: 'konto' },
  { id: 'leverantorer', namn: 'Leverantörer', slag: 'leverantor' },
  { id: 'historik', namn: 'Historik' },
];

function RegelverkSida() {
  const iAdressen = useSearchParams().get('flik');
  const [valdFlik, setValdFlik] = useState(iAdressen);
  const flik = FLIKAR.find((f) => f.id === valdFlik) ?? FLIKAR[0];
  const { poster, fel, ladda } = useRegelverk();
  const [synk, setSynk] = useState<{ klar_at: string | null; fel: string | null }>();
  useEffect(() => {
    let aktiv = true;
    let sist: string | null = null;
    const kontrollera = async () => {
      try {
        const svar = await fetch('/api/admin/regelverk?synk=1');
        if (!svar.ok) throw new Error();
        const info = await svar.json();
        if (!aktiv) return;
        if (sist && sist !== info.klar_at) void ladda();
        sist = info.klar_at;
        setSynk(info);
      } catch {
        if (aktiv) setSynk({ klar_at: null, fel: 'Kunde inte läsa synkstatus.' });
      }
    };
    void kontrollera();
    const timer = setInterval(kontrollera, 30000);
    return () => { aktiv = false; clearInterval(timer); };
  }, [ladda]);
  const [sok, setSok] = useState('');
  const [oppen, setOppen] = useState<{ slag: Slag; nyckel: string | null } | null>(null);
  const antal = (slag: Slag) => (poster ?? []).filter((p) => p.slag === slag).length;
  const synliga = useMemo(() => (flik.slag ? sokPoster(poster ?? [], flik.slag, sok) : []), [poster, flik.slag, sok]);

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-2xl font-bold text-slate-900">Regelverk</h1>
        <a href={REGELARK_URL} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm text-blue-700 hover:underline">Öppna i Google Sheets</a>
        <a href="/api/admin/regelverk?fil=xlsx" className="text-sm text-blue-700 hover:underline">Ladda ner som Excel</a>
      </div>
      <p className="text-sm text-slate-600 mt-1">Det Flöde bokför efter. En ändring gäller alla kunder från nästa körning. Det som redan är bokfört ändras först när filen körs om.</p>
      <p className="text-sm text-slate-600 mt-1">
        Google Sheets synkas varje minut. {synk?.klar_at && <>Senaste körning {new Date(synk.klar_at).toLocaleString('sv-SE')}.</>}
        {' '}<span className="text-amber-800">{synk?.fel || (synk?.klar_at && Date.now() - Date.parse(synk.klar_at) > 180000 ? 'Synkningen är försenad.' : '')}</span>
      </p>

      <div className="flex gap-5 sm:gap-6 mt-4 mb-4 overflow-x-auto [scrollbar-width:none] shadow-[inset_0_-1px_0_#e2e8f0]">
        {FLIKAR.map((f) => (
          <button key={f.id} onClick={() => { setSok(''); setValdFlik(f.id); window.history.replaceState(null, '', `?flik=${f.id}`); }}
            className={`shrink-0 py-2.5 text-sm border-b-2 transition ${flik.id === f.id ? 'border-slate-900 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {f.namn}{f.slag && poster && <span className="ml-1.5 text-xs text-slate-400 tabular-nums">{antal(f.slag)}</span>}
          </button>
        ))}
      </div>

      <div className="flex gap-2 mb-4">
        <input value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Sök" aria-label="Sök"
          className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-blue-500" />
        {flik.slag && (
          <button onClick={() => setOppen({ slag: flik.slag!, nyckel: null })} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg whitespace-nowrap">
            + {SLAGNAMN[flik.slag].ny}
          </button>
        )}
      </div>

      {fel && <p className="text-sm text-red-600 mb-3">{fel}</p>}
      {!flik.slag ? <HistorikLista onAndrad={ladda} sok={sok.trim()} />
        : !poster ? !fel && <p className="text-sm text-slate-500">Laddar…</p>
        : synliga.length ? <Postlista poster={synliga} onOppna={(nyckel) => setOppen({ slag: flik.slag!, nyckel })} />
        : <p className="text-sm text-slate-500">Inget matchar sökningen.</p>}

      {oppen && <RegelverkRuta slag={oppen.slag} nyckel={oppen.nyckel} onStang={() => setOppen(null)} onSparad={ladda} />}
    </div>
  );
}

export default function Sida() {
  return <Suspense><RegelverkSida /></Suspense>;
}
