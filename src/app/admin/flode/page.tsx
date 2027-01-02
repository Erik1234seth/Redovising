'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Flode } from '../_flode';
import { Forhandsvisning } from '../_forhandsvisning';
import { Kundfragor, useKundfragor } from '../_kundfragor';
import { RAKNA_OM } from '../_nav-menu';
import { useNummersok } from '../_nummersok';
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
 * Längst till höger ligger knapparna till mejlen med kunden, frågorna till
 * kunden, anteckningar om kunden, regler, konton, leverantörer och prompten (./_verktyg). De öppnas som rutor över
 * sidan, så att man inte behöver lämna flödet för att rätta något.
 *
 * På mobil får bara en sak plats i taget: kundlistan över hela bredden, och
 * när en kund är vald dess flöde, med en knapp tillbaka till listan.
 */

const LISTA_NYCKEL = 'flode-kundlista';
const SLAG: Partial<Record<Verktyg, Slag>> = { regler: 'regel', konton: 'konto', leverantorer: 'leverantor' };

const DATUM = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' });

/** Det som saknas hos kunden, i ord. Tomt när allt är klart, så att det bara står något när det finns något att göra. */
function saknasHos(k: FlodeKund): string {
  return [!k.bank && 'bankkoppling', !k.ombud && 'deklarationsombud', ...(k.saknas ?? [])].filter(Boolean).join(', ');
}

/** En kund i listan: namnet, och under det vad som väntar. */
function Kundrad({ k, vald, onValj, visaMejl }: { k: FlodeKund; vald: boolean; onValj: () => void; visaMejl: boolean }) {
  return (
    <li>
      <button type="button" onClick={onValj} aria-current={vald} title={k.foretag && k.foretag !== k.namn ? k.foretag : undefined}
        className={`w-full text-left px-4 py-2.5 transition ${vald ? 'bg-sky-100' : 'hover:bg-slate-50'}`}>
        <span className={`block text-[15px] truncate text-slate-900 ${vald ? 'font-semibold' : ''}`}>{k.namn}</span>
        {visaMejl && k.epost && <span className="block text-xs text-slate-600 break-all">{k.epost}</span>}
        <span className="block text-[13px] truncate text-slate-500 tabular-nums">
          {k.nya > 0 && <span className="font-medium text-blue-700">{k.nya} {k.nya === 1 ? 'nytt' : 'nya'} underlag</span>}
          {k.nya > 0 && k.granska > 0 && ' · '}
          {k.granska > 0 && `${k.granska} att granska`}
          {!k.nya && !k.granska && (k.senast ? `Senast ${DATUM.format(new Date(k.senast))}` : 'Inga underlag än')}
        </span>
      </button>
    </li>
  );
}

/** Kundens transaktioner med kontering, motivering, modell och kostnad som Excel (/api/admin/flode/excel). */
function LaddaNerExcel({ userId, namn }: { userId: string; namn: string }) {
  const [laddar, setLaddar] = useState(false);
  const [fel, setFel] = useState('');
  const hamta = async () => {
    setLaddar(true);
    setFel('');
    try {
      const res = await fetch(`/api/admin/flode/excel?userId=${encodeURIComponent(userId)}&namn=${encodeURIComponent(namn)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Kunde inte skapa filen');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'flode.xlsx');
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setFel(err instanceof Error ? err.message : String(err));
    } finally {
      setLaddar(false);
    }
  };
  return (
    <span>
      <button type="button" onClick={hamta} disabled={laddar} title="Alla transaktioner med kontering, motivering, modell och kostnad" className="text-blue-700 hover:underline disabled:opacity-50">
        {laddar ? 'Skapar Excel…' : 'Ladda ner Excel'}
      </button>
      {fel && <span role="alert" className="block text-red-600">{fel}</span>}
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
  const fragor = useKundfragor(valdId);
  const [visaSomKund, setVisaSomKund] = useState(false);
  const stangVisning = useCallback(() => setVisaSomKund(false), []);
  // Osparad text om kunden får inte följa med till, eller försvinna vid, ett kundbyte
  const farByta = () => !verktyg.oppet || !arKundens(verktyg.oppet) || verktyg.farLamna();
  const valj = (id: string) => { if (id !== valdId && farByta()) router.replace(`${pathname}?kund=${encodeURIComponent(id)}`, { scroll: false }); };
  const tillListan = () => { if (farByta()) router.replace(pathname, { scroll: false }); };

  const { traffar, status } = useNummersok(sok);
  const synliga = useMemo(() => {
    const q = sok.trim().toLowerCase();
    return (kunder ?? []).filter((k) => !q || traffar.some((t) => t.id === k.userId) || k.namn.toLowerCase().includes(q) || k.foretag?.toLowerCase().includes(q) || k.epost?.includes(q));
  }, [kunder, sok, traffar]);

  const vald = kunder?.find((k) => k.userId === valdId) ?? null;
  const medNya = (kunder ?? []).filter((k) => k.nya > 0).length;
  const oppet = verktyg.oppet && arKundens(verktyg.oppet) && !vald ? null : verktyg.oppet;
  const slag = oppet ? SLAG[oppet] : undefined;
  const knappar = { oppet, onValj: verktyg.valj, harKund: !!vald, antal: { fragor: fragor.attGora, anteckningar: kundensAnteckningar.anteckningar?.length ?? 0 } };

  return (
    <div className="flex gap-6 items-start">
      {/* På mobil syns listan bara när ingen kund är vald; på stor skärm när den inte är ihopfälld */}
      <aside className={`w-full md:w-64 shrink-0 md:sticky md:top-20 ${valdId ? 'hidden' : ''} ${listaOppen ? 'md:block' : 'md:hidden'}`}>
        <div className="flex items-center gap-2 mb-3">
          <h1 className="text-2xl font-bold text-slate-900 mr-auto">Flöde</h1>
          <button onClick={() => setListaOppen(false)} title="Fäll ihop kundlistan och visa kundkontexten"
            className="hidden md:block text-slate-400 hover:text-slate-800 hover:bg-white rounded-lg px-2 py-1 text-sm">«</button>
        </div>
        <input
          value={sok}
          onChange={(e) => setSok(e.target.value)}
          placeholder="Sök kund, person- eller org.nr" autoComplete="off"
          className="w-full mb-2 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {fel && <p className="text-sm text-red-600 mb-2">{fel}</p>}
        {!kunder && !fel && <p className="text-sm text-slate-400">Hämtar…</p>}
        {kunder && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-y-auto md:max-h-[calc(100vh-12.5rem)] [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent]">
            {([['Att göra', synliga.filter((k) => k.nya + k.granska > 0)], ['Klara', synliga.filter((k) => !(k.nya + k.granska))]] as const).map(([namn, lista]) => lista.length > 0 && (
              <section key={namn}>
                <h2 className="sticky top-0 bg-white px-4 pt-3 pb-1.5 text-[13px] font-medium text-slate-500">{namn} <span className="tabular-nums">{lista.length}</span></h2>
                <ul>{lista.map((k) => <Kundrad key={k.userId} k={k} visaMejl={traffar.length > 0} vald={k.userId === valdId} onValj={() => valj(k.userId)} />)}</ul>
              </section>
            ))}
            {!synliga.length && <p role="status" className="px-4 py-3 text-sm text-slate-500">{status || 'Inga kunder'}</p>}
          </div>
        )}
      </aside>

      <section className={`flex-1 min-w-0 ${valdId ? '' : 'hidden md:block'}`}>
        {valdId && (
          <button onClick={tillListan} className="md:hidden flex items-center gap-1 -ml-1 mb-2 px-1 py-1 text-sm text-blue-700">
            ← Kunder{medNya > 0 && <span className="ml-1 rounded-full bg-blue-600 text-white text-[10px] px-1.5 tabular-nums">{medNya}</span>}
          </button>
        )}
        {vald ? (
          <>
            <div className="flex items-start gap-4 mb-4">
              {!listaOppen && (
                <button onClick={() => setListaOppen(true)} title="Visa kundlistan"
                  className="hidden md:block border border-slate-300 bg-white hover:border-slate-400 text-slate-700 text-sm font-medium rounded-lg px-3 py-1.5 shrink-0">
                  » Kunder
                </button>
              )}
              <div className="min-w-0 mr-auto">
                <h2 className="text-2xl font-semibold text-slate-900 truncate">
                  {vald.namn}
                  {vald.foretag && vald.foretag !== vald.namn && <span className="ml-2.5 text-base font-normal text-slate-500">{vald.foretag}</span>}
                </h2>
                {saknasHos(vald) && <p className="text-sm text-slate-500">Saknas: {saknasHos(vald)}</p>}
              </div>
              <nav aria-label="Mer om kunden" className="flex gap-5 pt-1.5 shrink-0 text-sm">
                {vald.key && (
                  <>
                    <Link href={`/admin/person/${encodeURIComponent(vald.key)}`} className="text-blue-700 hover:underline">Personkort</Link>
                    <Link href={`/admin/person/${encodeURIComponent(vald.key)}#rapporter`} className="text-blue-700 hover:underline">Rapporter</Link>
                  </>
                )}
                <LaddaNerExcel key={vald.userId} userId={vald.userId} namn={vald.namn} />
              </nav>
            </div>
            <VerktygsKnappar {...knappar} rad />
            <Flode key={vald.userId} userId={vald.userId} personKey={vald.key} onLaddad={fragor.ladda} />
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
              : oppet === 'fragor' ? <Kundfragor key={vald!.userId} userId={vald!.userId} fragor={fragor} onOsparat={verktyg.setOsparat} onVisa={() => setVisaSomKund(true)} />
              : oppet === 'mejl' ? <KundensMejl key={vald!.userId} personKey={vald!.key} namn={vald!.namn} epost={vald!.epost} />
              : <Anteckningar key={vald!.userId} userId={vald!.userId} anteckningar={kundensAnteckningar.anteckningar} laddfel={kundensAnteckningar.fel}
                  onAndrad={kundensAnteckningar.ladda} onOsparat={verktyg.setOsparat} />}
          </VerktygsRuta>
        )}
      </aside>
      {visaSomKund && vald && <Forhandsvisning userId={vald.userId} onStang={stangVisning} />}
    </div>
  );
}

export default function FlodePage() {
  return <Suspense fallback={null}><FlodeSida /></Suspense>;
}
