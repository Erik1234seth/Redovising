'use client';

import { useCallback, useMemo, useState } from 'react';
import type { Slag } from '@/lib/regelverk';
import { LADDA_OM_FLODE, RegelverkRuta, SLAGNAMN, slangOsparat, useRegelverk } from '../_regelverk';
import { HistorikLista, Postlista, sokPoster } from '../_regelverk-lista';

/**
 * Knapparna till höger om Flöde: mejlen med kunden, frågorna till kunden,
 * anteckningar om kunden, regler, konton, leverantörer och prompten. Var och en öppnar en ruta bredvid knapparna. Rutan
 * spärrar inte sidan, så underlaget går att läsa och bläddra i samtidigt.
 */

export type Verktyg = 'mejl' | 'fragor' | 'regler' | 'konton' | 'leverantorer' | 'anteckningar' | 'prompt';

/** De som handlar om den öppna kunden. De andra gäller alla kunder och går att öppna utan kund. */
export const arKundens = (v: Verktyg) => v in KUNDENS;
/** Ordet mellan rubriken och kundens namn. */
const KUNDENS: Partial<Record<Verktyg, string>> = { mejl: 'med', fragor: 'till', anteckningar: 'om' };

const IKONER: Record<Verktyg, React.ReactNode> = {
  mejl: <path d="M3 6h18v13H3zM3 7l9 7 9-7" />,
  fragor: <path d="M12 21a9 9 0 1 0-8-4.9L3 21l4.9-1A9 9 0 0 0 12 21zM9.6 9.5a2.4 2.4 0 1 1 3.4 2.2c-.7.3-1 .8-1 1.5v.3M12 16.6v.1" />,
  regler: <path d="M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />,
  konton: <path d="M4 5h16v14H4zM4 10h16M10 10v9" />,
  leverantorer: <path d="M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5" />,
  anteckningar: <path d="M5 4h14v10l-5 6H5zM14 20v-6h5M9 9h6M9 13h2" />,
  prompt: <path d="M4 5h16v11h-8l-5 4v-4H4zM8 9h8M8 12h5" />,
};

/** Ordningen på knapparna: kundens först. */
export const VERKTYG: { id: Verktyg; namn: string; om: string }[] = [
  { id: 'mejl', namn: 'Mejl', om: 'Nyaste överst. Nya mejl hämtas från Gmail en gång i timmen.' },
  { id: 'fragor', namn: 'Frågor', om: 'AI:n skriver frågorna. Läs igenom och skicka dem till kunden.' },
  { id: 'anteckningar', namn: 'Anteckningar', om: 'Gäller bara den här kunden. AI:n följer dem varje gång den bokför.' },
  { id: 'regler', namn: 'Regler', om: 'Gäller alla kunder från nästa körning.' },
  { id: 'konton', namn: 'Konton', om: 'Gäller alla kunder från nästa körning.' },
  { id: 'leverantorer', namn: 'Leverantörer', om: 'Hur fakturor från en viss leverantör bokförs, för alla kunder.' },
  { id: 'prompt', namn: 'Prompt', om: 'Hur AI:n arbetar, för alla kunder. Regler för konton och moms hör hemma under Regler.' },
];

export function VerktygsKnappar({ oppet, onValj, harKund, antal, rad }: {
  oppet: Verktyg | null;
  onValj: (v: Verktyg) => void;
  harKund: boolean;
  /** Siffran på knappen: frågor att ta hand om, och anteckningar som finns. */
  antal: Partial<Record<Verktyg, number>>;
  /** På rad ovanför flödet, på skärmar där de inte får plats till höger. */
  rad?: boolean;
}) {
  return (
    <div role="group" aria-label="Kunden och regelverket"
      className={rad ? 'lg:hidden flex gap-2 mb-4 -mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto [scrollbar-width:none]' : 'hidden lg:flex flex-col gap-1 bg-white border border-slate-200 rounded-xl p-1.5'}>
      {VERKTYG.map(({ id, namn }) => {
        const av = arKundens(id) && !harKund;
        const vald = oppet === id;
        return (
          <button key={id} type="button" onClick={() => onValj(id)} disabled={av} aria-expanded={vald} aria-haspopup="dialog" title={av ? 'Välj en kund först' : undefined}
            className={`relative shrink-0 flex items-center rounded-lg font-medium transition disabled:text-slate-300 ${rad ? 'gap-1.5 border px-3 py-2 text-sm' : 'flex-col gap-1 px-1 py-2.5 text-xs'} ${
              vald ? 'bg-sky-100 text-sky-950 border-sky-200' : `text-slate-700 border-slate-300 ${rad ? 'bg-white' : ''} enabled:hover:bg-slate-100`}`}>
            <svg viewBox="0 0 24 24" className={rad ? 'w-4 h-4' : 'w-5 h-5'} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{IKONER[id]}</svg>
            {namn}
            {!av && !!antal[id] && (
              <span className={`min-w-[18px] h-[18px] px-1 rounded-full ${id === 'fragor' ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-800'} text-[11px] leading-[18px] text-center tabular-nums ${rad ? '' : 'absolute top-1 right-3'}`}>{antal[id]}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Rutan bredvid knapparna. På smala skärmar täcker den allt under menyn. */
export function VerktygsRuta({ verktyg, kund, onStang, children }: { verktyg: Verktyg; /** Namnet, för det som är kundens. */ kund: string | null; onStang: () => void; children: React.ReactNode }) {
  const v = VERKTYG.find((x) => x.id === verktyg)!;
  return (
    <div role="dialog" aria-label={v.namn} onKeyDown={(e) => { if (e.key === 'Escape') onStang(); }}
      className={`fixed inset-x-0 top-14 bottom-0 z-50 lg:absolute lg:inset-auto lg:top-0 lg:right-full lg:mr-3 lg:h-[calc(100vh-7rem)] bg-white lg:border lg:border-slate-200 lg:rounded-xl shadow-xl flex flex-col overflow-hidden ${
        verktyg === 'prompt' ? 'lg:w-[min(820px,calc(100vw-10rem))]' : verktyg === 'mejl' || verktyg === 'fragor' ? 'lg:w-[640px]' : 'lg:w-[560px]'}`}>
      <div className="flex items-start gap-3 px-5 py-3.5 border-b border-slate-200">
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900 truncate">{v.namn}{kund && arKundens(verktyg) ? ` ${KUNDENS[verktyg]} ${kund}` : ''}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{v.om}</p>
        </div>
        <button type="button" onClick={onStang} className="ml-auto -mr-2 -mt-1 w-9 h-9 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 text-xl leading-none" aria-label="Stäng">×</button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
    </div>
  );
}

/** Söka, ändra och lägga till i regler, konton eller leverantörer, med historik att ångra i. */
export function RegelverkVerktyg({ slag, onOsparat }: { slag: Slag; onOsparat: (osparat: boolean) => void }) {
  const { poster, fel, ladda } = useRegelverk();
  const [sok, setSok] = useState('');
  const [oppen, setOppen] = useState<{ nyckel: string | null } | null>(null);
  const [historik, setHistorik] = useState(false);
  const [sparad, setSparad] = useState(false);
  const synliga = useMemo(() => sokPoster(poster ?? [], slag, sok), [poster, slag, sok]);
  const andrat = useCallback(() => {
    ladda();
    window.dispatchEvent(new Event(LADDA_OM_FLODE));
  }, [ladda]);
  const flera = VERKTYG.find((v) => v.id === (slag === 'regel' ? 'regler' : slag === 'konto' ? 'konton' : 'leverantorer'))!.namn.toLowerCase();

  return (
    <div className="relative h-full">
      {oppen && (
        <div className="absolute inset-0 z-10 bg-white overflow-y-auto">
          <RegelverkRuta slag={slag} nyckel={oppen.nyckel} onStang={() => setOppen(null)} onSparad={() => { setSparad(true); andrat(); }}
            inbaddad={{ tillbaka: `Alla ${flera}`, onOsparat }} />
        </div>
      )}
      {/* Listan ligger kvar bakom, så att man kommer tillbaka till samma ställe och sökning */}
      <div inert={!!oppen} className="h-full overflow-y-auto px-5 py-4">
        <div className="flex gap-2 mb-3">
          <input value={sok} onChange={(e) => setSok(e.target.value)} placeholder={historik ? 'Sök i historiken' : `Sök bland ${flera}`} aria-label="Sök" autoFocus
            className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500" />
          {!historik && (
            <button type="button" onClick={() => { setSparad(false); setOppen({ nyckel: null }); }} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg whitespace-nowrap">
              + {SLAGNAMN[slag].ny}
            </button>
          )}
        </div>
        <div className="flex items-baseline gap-3 mb-2 text-sm">
          {sparad ? <span role="status" className="text-emerald-700">Sparat. Gäller från nästa körning.</span>
            : <span className="text-slate-500">{!historik && poster ? `${synliga.length} ${synliga.length === 1 ? SLAGNAMN[slag].en.toLowerCase() : flera}` : ''}</span>}
          <button type="button" onClick={() => { setSok(''); setSparad(false); setHistorik(!historik); }} className="ml-auto text-blue-700 hover:underline">
            {historik ? `Tillbaka till ${flera}` : 'Historik och ångra'}
          </button>
        </div>
        {fel && <p className="text-sm text-red-600 mb-3">{fel}</p>}
        {historik ? <HistorikLista slag={slag} sok={sok.trim()} onAndrad={andrat} />
          : !poster ? !fel && <p className="text-sm text-slate-500">Laddar…</p>
          : synliga.length ? <Postlista poster={synliga} onOppna={(nyckel) => { setSparad(false); setOppen({ nyckel }); }} />
          : <p className="text-sm text-slate-500">Inget matchar sökningen.</p>}
      </div>
    </div>
  );
}

/** Vilken ruta som är öppen, och en fråga innan osparad text kastas. */
export function useVerktyg() {
  const [oppet, setOppet] = useState<Verktyg | null>(null);
  const [osparat, setOsparat] = useState(false);
  const farLamna = () => !osparat || slangOsparat();
  return {
    oppet,
    setOsparat,
    /** Samma knapp igen stänger. */
    valj: (v: Verktyg | null) => { if (farLamna()) setOppet(v === oppet ? null : v); },
    farLamna,
  };
}
