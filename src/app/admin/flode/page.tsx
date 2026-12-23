'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Flode } from '../_flode';
import { RAKNA_OM } from '../_nav-menu';
import { KundKontext } from './_kundkontext';
import { Anteckningar, useAnteckningar } from './_anteckningar';
import { KundensMejl } from './_mejl';
import { FlodesPrompt } from './_prompt';
import { RegelverkVerktyg, VerktygsKnappar, VerktygsRuta, arKundens, useVerktyg, type Verktyg } from './_verktyg';
import type { Slag } from '@/lib/regelverk';
import type { FlodeKund } from '@/lib/admin-types';

/**
 * Flöde — huvudarbetet: läsa, kontrollera och kontera kundernas underlag.
 *
 * Låg som en flik i personkortet till 2026-11-22. Här väljer man kund i
 * listan till vänster, där alla kunder finns, och de som har nya underlag (aldrig körda, eller där
 * kunden svarat sedan senaste körningen) står först. Vald kund ligger i
 * adressen som ?kund=<profil-id>, så att en länk hit kan peka på en kund.
 *
 * Kundlistan går att fälla ihop. Då får Flöde mer plats och kundkontexten
 * (verksamhet, metod, moms, senaste händelser) visas till höger i stället.
 * Valet sparas i webbläsaren.
 *
 * Längst till höger ligger knapparna till mejlen med kunden, anteckningar om
 * kunden, regler, konton, leverantörer och prompten (./_verktyg). De öppnas som rutor över
 * sidan, så att man inte behöver lämna flödet för att rätta något.
 *
 * På mobil får bara en sak plats i taget: kundlistan över hela bredden, och
 * när en kund är vald dess flöde, med en knapp tillbaka till listan.
 */

const LISTA_NYCKEL = 'flode-kundlista';
const SLAG: Partial<Record<Verktyg, Slag>> = { regler: 'regel', konton: 'konto', leverantorer: 'leverantor' };

const DATUM = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' });

/**
 * Det kunden har gjort, som ikoner efter namnet: färgad när det är klart, grå
 * när det saknas. Musen över ikonen säger vad den betyder.
 */
function Uppfyllt({ kund, liten }: { kund: FlodeKund; /** Mindre ikoner, för kundlistan. */ liten?: boolean }) {
  const saknas = kund.saknas ?? [];
  const krav = [
    { klar: !!kund.bank, ja: 'Banken är kopplad', nej: 'Banken är inte kopplad', ikon: (
      <path d="M3 10h18M5 10v8m4-8v8m6-8v8m4-8v8M3 21h18M12 3l9 5H3l9-5z" />
    ) },
    { klar: !!kund.ombud, ja: 'Vi är deklarationsombud', nej: 'Vi är inte deklarationsombud än', ikon: (
      <path d="M9 12l2 2 4-4M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" />
    ) },
    { klar: !saknas.length, ja: 'Kunduppgifterna är ifyllda', nej: `Saknas: ${saknas.join(', ')}`, ikon: (
      <path d="M9 4h6v3H9zM9 5H6v16h12V5h-3M9 14l2 2 4-4" />
    ) },
  ];
  return (
    <span className={`flex items-center ${liten ? 'gap-1' : 'gap-1.5'}`}>
      {krav.map((k) => (
        <span key={k.ja} title={k.klar ? k.ja : k.nej} aria-label={k.klar ? k.ja : k.nej}
          className={`flex items-center justify-center rounded-full ${liten ? 'w-5 h-5' : 'w-7 h-7'} ${k.klar ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
          <svg viewBox="0 0 24 24" className={liten ? 'w-3 h-3' : 'w-4 h-4'} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{k.ikon}</svg>
        </span>
      ))}
    </span>
  );
}

function FlodeSida() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const valdId = params.get('kund');

  const [kunder, setKunder] = useState<FlodeKund[] | null>(null);
  const [fel, setFel] = useState('');
  const [sok, setSok] = useState('');
  const [listaOppen, setListaOppenState] = useState(true);
  useEffect(() => {
    try { if (localStorage.getItem(LISTA_NYCKEL) === 'stangd') setListaOppenState(false); } catch { /* utan lagring: öppen */ }
  }, []);
  const setListaOppen = (oppen: boolean) => {
    setListaOppenState(oppen);
    try { localStorage.setItem(LISTA_NYCKEL, oppen ? 'oppen' : 'stangd'); } catch { /* bara för den här gången */ }
  };

  const ladda = useCallback(() => {
    fetch('/api/admin/flode').then((r) => r.json()).then((d) => {
      if (d.error) setFel(d.error);
      else { setFel(''); setKunder(d.kunder); }
    }).catch(() => setFel('Kunde inte hämta kunderna'));
  }, []);

  useEffect(() => { ladda(); }, [ladda]);
  // Siffrorna ändras när en körning är klar — räkna om då och då, och när fönstret får fokus
  useEffect(() => {
    const t = setInterval(ladda, 60_000);
    window.addEventListener('focus', ladda);
    window.addEventListener(RAKNA_OM, ladda);
    return () => { clearInterval(t); window.removeEventListener('focus', ladda); window.removeEventListener(RAKNA_OM, ladda); };
  }, [ladda]);

  const verktyg = useVerktyg();
  const kundensAnteckningar = useAnteckningar(valdId);
  // Anteckningarna är kundens: osparad text får inte följa med till, eller försvinna vid, ett kundbyte
  const farByta = () => verktyg.oppet !== 'anteckningar' || verktyg.farLamna();
  const valj = (id: string) => { if (id !== valdId && farByta()) router.replace(`${pathname}?kund=${encodeURIComponent(id)}`, { scroll: false }); };
  const tillListan = () => { if (farByta()) router.replace(pathname, { scroll: false }); };

  const synliga = useMemo(() => {
    const q = sok.trim().toLowerCase();
    return (kunder ?? []).filter((k) => !q || k.namn.toLowerCase().includes(q) || k.foretag?.toLowerCase().includes(q) || k.epost?.includes(q));
  }, [kunder, sok]);

  const vald = kunder?.find((k) => k.userId === valdId) ?? null;
  const medNya = (kunder ?? []).filter((k) => k.nya > 0).length;
  const oppet = verktyg.oppet && arKundens(verktyg.oppet) && !vald ? null : verktyg.oppet;
  const slag = oppet ? SLAG[oppet] : undefined;
  const knappar = { oppet, onValj: verktyg.valj, harKund: !!vald, antal: kundensAnteckningar.anteckningar?.length ?? 0 };

  return (
    <div className="flex gap-6 items-start">
      {/* På mobil syns listan bara när ingen kund är vald; på stor skärm när den inte är ihopfälld */}
      <aside className={`w-full md:w-64 shrink-0 md:sticky md:top-20 ${valdId ? 'hidden' : ''} ${listaOppen ? 'md:block' : 'md:hidden'}`}>
        <div className="flex items-center gap-2 mb-1">
          <h1 className="text-2xl font-bold text-slate-900 mr-auto">Flöde</h1>
          <button onClick={() => setListaOppen(false)} title="Fäll ihop kundlistan och visa kundkontexten"
            className="hidden md:block text-slate-400 hover:text-slate-800 hover:bg-white rounded-lg px-2 py-1 text-sm">«</button>
        </div>
        <p className="text-xs text-slate-500 mb-3">
          {kunder ? (medNya ? `${medNya} ${medNya === 1 ? 'kund' : 'kunder'} med nya underlag` : 'Inga nya underlag') : ' '}
        </p>
        <input
          value={sok}
          onChange={(e) => setSok(e.target.value)}
          placeholder="Sök kund"
          className="w-full mb-2 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {fel && <p className="text-sm text-red-600 mb-2">{fel}</p>}
        {!kunder && !fel && <p className="text-sm text-slate-400">Hämtar…</p>}
        <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 md:max-h-[calc(100vh-14rem)] md:overflow-y-auto">
          {synliga.map((k) => (
            <li key={k.userId}>
              <button
                type="button"
                onClick={() => valj(k.userId)}
                className={`w-full text-left px-3 py-3 md:py-2.5 transition ${k.userId === valdId ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
              >
                <div className="flex items-center gap-2">
                  <span className={`text-sm truncate mr-auto ${k.userId === valdId ? 'text-blue-800 font-medium' : 'text-slate-900'}`} title={k.foretag && k.foretag !== k.namn ? k.foretag : undefined}>{k.namn}</span>
                  {k.nya > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-bold leading-5 text-center tabular-nums" title="Nya underlag att köra">
                      {k.nya}
                    </span>
                  )}
                  {k.granska > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold leading-5 text-center tabular-nums" title="Transaktioner att granska">
                      {k.granska}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                  <span className="truncate mr-auto">{k.senast ? `${k.underlag} underlag · senast ${DATUM.format(new Date(k.senast))}` : 'Inga underlag än'}</span>
                  <Uppfyllt kund={k} liten />
                </div>
              </button>
            </li>
          ))}
          {kunder && !synliga.length && <li className="px-3 py-3 text-sm text-slate-400">Inga kunder</li>}
        </ul>
      </aside>

      <section className={`flex-1 min-w-0 ${valdId ? '' : 'hidden md:block'}`}>
        {valdId && (
          <button onClick={tillListan} className="md:hidden flex items-center gap-1 -ml-1 mb-2 px-1 py-1 text-sm text-blue-700">
            ← Kunder{medNya > 0 && <span className="ml-1 rounded-full bg-blue-600 text-white text-[10px] px-1.5 tabular-nums">{medNya}</span>}
          </button>
        )}
        {vald ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-4">
              {!listaOppen && (
                <button onClick={() => setListaOppen(true)} title="Visa kundlistan"
                  className="hidden md:flex items-center gap-1.5 border border-slate-300 bg-white hover:border-slate-400 text-slate-700 text-xs font-medium rounded-lg px-2.5 py-1.5 shrink-0">
                  » Kunder{medNya > 0 && <span className="rounded-full bg-blue-600 text-white text-[10px] px-1.5 tabular-nums">{medNya}</span>}
                </button>
              )}
              <h2 className="w-full sm:w-auto text-xl font-semibold text-slate-900 truncate">
                {vald.namn}
                {vald.foretag && vald.foretag !== vald.namn && <span className="ml-2 text-base font-normal text-slate-400">{vald.foretag}</span>}
              </h2>
              <Uppfyllt kund={vald} />
              {vald.key && (
                <Link href={`/admin/person/${encodeURIComponent(vald.key)}`} className="text-sm text-blue-700 hover:underline">
                  Personkort →
                </Link>
              )}
              {vald.key && (
                <Link href={`/admin/person/${encodeURIComponent(vald.key)}#rapporter`} className="text-sm text-blue-700 hover:underline">
                  Rapporter →
                </Link>
              )}
            </div>
            <VerktygsKnappar {...knappar} rad />
            <Flode key={vald.userId} userId={vald.userId} personKey={vald.key} />
          </>
        ) : valdId && !kunder ? (
          <p className="text-sm text-slate-400">Hämtar…</p>
        ) : !listaOppen ? (
          <button onClick={() => setListaOppen(true)} className="w-full bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-sm text-blue-700 hover:border-slate-400">
            Visa kundlistan och välj en kund
          </button>
        ) : (
          <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-sm text-slate-500">
            {valdId && kunder ? 'Kunden har inga underlag.' : 'Välj en kund i listan.'}
          </div>
        )}
      </section>

      {!listaOppen && vald?.key && (
        <aside className="hidden lg:block w-80 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
          <KundKontext personKey={vald.key} />
        </aside>
      )}

      {/* På smala skärmar ligger knapparna ovanför flödet, och här finns bara rutan */}
      <aside className="max-lg:contents lg:block lg:w-[104px] shrink-0 lg:sticky lg:top-20 lg:z-30">
        <VerktygsKnappar {...knappar} />
        {oppet && (
          <VerktygsRuta verktyg={oppet} kund={vald?.namn ?? null} onStang={() => verktyg.valj(null)}>
            {slag ? <RegelverkVerktyg key={slag} slag={slag} onOsparat={verktyg.setOsparat} />
              : oppet === 'prompt' ? <FlodesPrompt onOsparat={verktyg.setOsparat} />
              : oppet === 'mejl' ? <KundensMejl key={vald!.userId} personKey={vald!.key} namn={vald!.namn} epost={vald!.epost} />
              : <Anteckningar key={vald!.userId} userId={vald!.userId} anteckningar={kundensAnteckningar.anteckningar} laddfel={kundensAnteckningar.fel}
                  onAndrad={kundensAnteckningar.ladda} onOsparat={verktyg.setOsparat} />}
          </VerktygsRuta>
        )}
      </aside>
    </div>
  );
}

export default function FlodePage() {
  return <Suspense fallback={null}><FlodeSida /></Suspense>;
}
