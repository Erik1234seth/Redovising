'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { FlodeKund, InkorgKonversation } from '@/lib/admin-types';

/**
 * Huvudsidorna, som vanliga länkar i menyraden: Flöde, Inlämning, Inkorg och
 * Medarbetaren (AI-medarbetaren, sedan 2026-11-30).
 * Resten ligger i dropdownen Mer (Ringlista m.fl. sedan 2026-11-25, Ärenden,
 * Löpande bokföring och Bokslut sedan 2026-11-29).
 *
 * SMS-utkast, Underlag, Möten och Systemstatus togs bort härifrån 2026-10-10.
 * Sidorna finns kvar på sina adresser tills Inkorgen, Ärenden och Översikten
 * tar över det de gör.
 *
 * Siffran i hörnet räknas som på översikten, från samma routes som sidorna:
 * - Inkorg: olästa konversationer
 * - Ärenden: ingen siffra (borttagen 2026-11-29)
 * - Kalender: det som står i kalendern idag, med möten
 * - Flöde: kunder med nya underlag att köra
 * - Inlämning: deklarationer kvar att lämna in, deadline inom 30 dagar eller försenade
 * Röd när något är försenat, utom Inlämning som alltid är blå. En siffra som
 * inte gick att hämta visas inte alls.
 *
 * På mobil (under md) får länkarna inte plats i raden. Där visas sidans namn
 * bredvid Admin och en menyknapp (MobilMeny) med alla sidor och Logga ut.
 */

const ITEMS: { href: string; label: string }[] = [
  { href: '/admin/flode', label: 'Flöde' },
  { href: '/admin/inlamning', label: 'Inlämning' },
  { href: '/admin/inkorg', label: 'Inkorg' },
  { href: '/admin/medarbetare', label: 'Derek' },
];

/** Under Mer. Ärenden, Löpande bokföring och Bokslut flyttades hit 2026-11-29. */
const MER: { href: string; label: string }[] = [
  { href: '/admin/arenden', label: 'Ärenden' },
  { href: '/admin/kontoplan/lopande', label: 'Löpande bokföring' },
  { href: '/admin/kontoplan/bokslut', label: 'Bokslut' },
  { href: '/admin/ringlista', label: 'Ringlista' },
  { href: '/admin/kampanj', label: 'Mejlutskick' },
  { href: '/admin/kalender', label: 'Kalender' },
  { href: '/admin/flodesschema', label: 'Flödesschema' },
  { href: '/admin/testflode', label: 'Testflöde' },
];

const arAktiv = (pathname: string | null, href: string) => pathname === href || !!pathname?.startsWith(`${href}/`);

function Siffra({ r }: { r: { antal: number; bradskande: boolean } | null | undefined }) {
  if (!r || r.antal <= 0) return null;
  return (
    <span
      className={`absolute -top-2 -right-3.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-[18px] text-center text-white tabular-nums ${
        r.bradskande ? 'bg-red-600' : 'bg-blue-600'
      }`}
    >
      {r.antal > 99 ? '99+' : r.antal}
    </span>
  );
}

const POLL_MS = 60_000;

/** Skickas med `window.dispatchEvent(new Event(RAKNA_OM))` när siffrorna ska räknas om direkt. */
export const RAKNA_OM = 'admin:rakna-om';

type Raknare = Record<string, { antal: number; bradskande: boolean } | null>;

const hamta = <T,>(url: string, valj: (d: Record<string, unknown>) => T): Promise<T | null> =>
  fetch(url).then((r) => r.json()).then((d) => (d.error ? null : valj(d))).catch(() => null);

async function raknaAlla(): Promise<Raknare> {
  const idag = new Date().toLocaleDateString('sv-SE');
  const [flode, inlamning, inkorg, kalender] = await Promise.all([
    hamta('/api/admin/flode', (d) => (d.kunder as FlodeKund[]).filter((k) => k.nya > 0).length),
    hamta('/api/admin/inlamning/ko?antal=1', (d) => Object.values(d as Record<string, { antal: number; forsenade: number }>)
      // Alltid blå, även när något är försenat (Eriks val 2026-11-29)
      .reduce((s, t) => ({ antal: s.antal + t.antal, bradskande: false }), { antal: 0, bradskande: false })),
    hamta('/api/admin/inkorg', (d) => d.konversationer as InkorgKonversation[]),
    hamta(`/api/admin/kalender?fran=${idag}&tom=${idag}`, (d) => ((d.handelser as unknown[]).length + (d.moten as unknown[]).length)),
  ]);

  return {
    '/admin/flode': flode !== null ? { antal: flode, bradskande: false } : null,
    '/admin/inlamning': inlamning,
    '/admin/inkorg': inkorg ? { antal: inkorg.filter((k) => k.olast).length, bradskande: false } : null,
    // Ärenden har ingen siffra sedan 2026-11-29 — Erik ville inte se de röda varningarna
    '/admin/kalender': kalender !== null ? { antal: kalender, bradskande: false } : null,
  };
}

/** Siffrorna i menyn. Räknas en gång i skalet och delas av menyraden och mobilmenyn — först när man är inloggad. */
export function useRaknare(aktiv: boolean): Raknare {
  const pathname = usePathname();
  const [raknare, setRaknare] = useState<Raknare>({});

  const ladda = useCallback(() => { raknaAlla().then(setRaknare); }, []);

  useEffect(() => {
    if (!aktiv) return;
    const t = setInterval(ladda, POLL_MS);
    const onFocus = () => ladda();
    window.addEventListener('focus', onFocus);
    // Sidorna kan be om en ny räkning när något ändrats, t.ex. inkorgen när en konversation lästs
    window.addEventListener(RAKNA_OM, onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); window.removeEventListener(RAKNA_OM, onFocus); };
  }, [ladda, aktiv]);

  // Byte av sida räknar om — det man just gjort (läst, bockat av) ska synas direkt
  useEffect(() => { if (aktiv) ladda(); }, [ladda, pathname, aktiv]);

  return raknare;
}

/** Menyraden på stor skärm. På mobil tar MobilMeny över. */
export default function NavMenu({ raknare }: { raknare: Raknare }) {
  const pathname = usePathname();

  return (
    <div className="hidden md:flex items-center gap-5">
      {ITEMS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`relative text-sm transition hover:text-blue-700 ${arAktiv(pathname, item.href) ? 'text-slate-900 font-medium' : 'text-slate-600'}`}
        >
          {item.label}
          <Siffra r={raknare[item.href]} />
        </Link>
      ))}
      <Mer pathname={pathname} raknare={raknare} />
    </div>
  );
}

/** Sidans namn i menyraden på mobil, där länkarna inte får plats. */
export function AktivSida() {
  const pathname = usePathname();
  const sida = [...ITEMS, ...MER].find((m) => arAktiv(pathname, m.href));
  if (!sida) return null;
  return <span className="md:hidden text-sm text-slate-500 truncate">{sida.label}</span>;
}

/**
 * Mobilmenyn: en knapp som fäller ut alla sidor under menyraden, huvudsidorna
 * först med sina siffror, sedan det som ligger under Mer och Logga ut.
 */
export function MobilMeny({ raknare, onLoggaUt }: { raknare: Raknare; onLoggaUt: () => void }) {
  const pathname = usePathname();
  const [oppen, setOppen] = useState(false);

  useEffect(() => { setOppen(false); }, [pathname]);
  useEffect(() => {
    if (!oppen) return;
    const tangent = (e: KeyboardEvent) => { if (e.key === 'Escape') setOppen(false); };
    document.addEventListener('keydown', tangent);
    // Sidan under ska inte rulla medan menyn är öppen
    const fore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', tangent); document.body.style.overflow = fore; };
  }, [oppen]);

  const huvud = ITEMS.map((m) => raknare[m.href]).filter((r): r is { antal: number; bradskande: boolean } => !!r && r.antal > 0);
  const summa = huvud.length ? { antal: huvud.reduce((a, r) => a + r.antal, 0), bradskande: huvud.some((r) => r.bradskande) } : null;

  const rad = (m: { href: string; label: string }, stor: boolean) => {
    const r = raknare[m.href];
    const aktiv = arAktiv(pathname, m.href);
    return (
      <Link key={m.href} href={m.href}
        className={`flex items-center justify-between gap-3 px-4 rounded-xl ${stor ? 'py-3 text-base' : 'py-2.5 text-sm'} ${aktiv ? 'bg-slate-100 text-slate-900 font-medium' : 'text-slate-700 active:bg-slate-50'}`}>
        {m.label}
        {r && r.antal > 0 && (
          <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-bold leading-[22px] text-center text-white tabular-nums ${r.bradskande ? 'bg-red-600' : 'bg-blue-600'}`}>
            {r.antal > 99 ? '99+' : r.antal}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="md:hidden">
      <button type="button" onClick={() => setOppen((o) => !o)} aria-expanded={oppen} aria-label={oppen ? 'Stäng menyn' : 'Meny'}
        className="relative w-10 h-10 -mr-2 flex items-center justify-center rounded-full text-slate-700 hover:bg-slate-100">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          {oppen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
        {!oppen && summa && (
          <span className={`absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-[18px] text-center text-white tabular-nums ${summa.bradskande ? 'bg-red-600' : 'bg-blue-600'}`}>
            {summa.antal > 99 ? '99+' : summa.antal}
          </span>
        )}
      </button>
      {oppen && (
        <>
          <div className="fixed inset-0 top-14 z-40 bg-slate-900/30" onClick={() => setOppen(false)} />
          <div className="fixed inset-x-0 top-14 z-50 max-h-[calc(100dvh-3.5rem)] overflow-y-auto bg-white border-b border-slate-200 shadow-lg px-3 pt-2 pb-3">
            <Link href="/admin" className={`flex px-4 py-3 rounded-xl text-base ${pathname === '/admin' ? 'bg-slate-100 text-slate-900 font-medium' : 'text-slate-700'}`}>Översikt</Link>
            {ITEMS.map((m) => rad(m, true))}
            <div className="my-2 border-t border-slate-100" />
            <div className="grid grid-cols-2 gap-x-1">
              {MER.map((m) => rad(m, false))}
            </div>
            <div className="my-2 border-t border-slate-100" />
            <button type="button" onClick={onLoggaUt} className="w-full text-left px-4 py-2.5 rounded-xl text-sm text-slate-500 active:bg-slate-50">
              Logga ut
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Dropdownen Mer. Siffrorna på sidorna i den summeras på knappen. */
function Mer({ pathname, raknare }: { pathname: string | null; raknare: Raknare }) {
  const [oppen, setOppen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Stängs vid sidbyte, klick utanför och Escape
  useEffect(() => { setOppen(false); }, [pathname]);
  useEffect(() => {
    if (!oppen) return;
    const klick = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOppen(false); };
    const tangent = (e: KeyboardEvent) => { if (e.key === 'Escape') setOppen(false); };
    document.addEventListener('mousedown', klick);
    document.addEventListener('keydown', tangent);
    return () => { document.removeEventListener('mousedown', klick); document.removeEventListener('keydown', tangent); };
  }, [oppen]);

  const siffror = MER.map((m) => raknare[m.href]).filter((r): r is { antal: number; bradskande: boolean } => !!r && r.antal > 0);
  const summa = siffror.length ? { antal: siffror.reduce((a, r) => a + r.antal, 0), bradskande: siffror.some((r) => r.bradskande) } : null;
  const aktiv = MER.some((m) => arAktiv(pathname, m.href));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOppen((o) => !o)}
        aria-expanded={oppen}
        className={`relative flex items-center gap-1 text-sm transition hover:text-blue-700 ${aktiv ? 'text-slate-900 font-medium' : 'text-slate-600'}`}
      >
        Mer
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`transition ${oppen ? 'rotate-180' : ''}`}>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {!oppen && <Siffra r={summa} />}
      </button>
      {oppen && (
        <div className="absolute right-0 top-full mt-2 z-50 min-w-[180px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {MER.map((m) => {
            const r = raknare[m.href];
            return (
              <Link
                key={m.href}
                href={m.href}
                className={`flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-slate-50 ${arAktiv(pathname, m.href) ? 'text-slate-900 font-medium' : 'text-slate-700'}`}
              >
                {m.label}
                {r && r.antal > 0 && (
                  <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-[18px] text-center text-white tabular-nums ${r.bradskande ? 'bg-red-600' : 'bg-blue-600'}`}>
                    {r.antal > 99 ? '99+' : r.antal}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
