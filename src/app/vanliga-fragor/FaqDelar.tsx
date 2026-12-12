'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';

const NAV_BG = BRAND.navy;
const BLUE = BRAND.blue;
const SKY_SURFACE = BRAND.skySurface;

export type FaqFraga = {
  q: string;
  /** Vanlig text. Tomrad (\n\n) delar svaret i stycken. */
  a: string;
  /** Valfria länkar under svaret, t.ex. till en guide. Kommer inte med i JSON-LD. */
  lankar?: { href: string; text: string }[];
};

export type FaqKategori = {
  id: string;
  titel: string;
  fragor: FaqFraga[];
};

/**
 * Dragspelet: samma utseende som startsidans FAQ, men flera svar kan vara
 * öppna samtidigt och stängda svar ligger utanför tabbordningen (inert).
 */
export function FaqDragspel({ kategori }: { kategori: FaqKategori }) {
  const [oppna, setOppna] = useState<Set<number>>(() => new Set());

  const vaxla = (i: number) =>
    setOppna((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <ul className="border-t border-slate-200">
      {kategori.fragor.map((item, i) => {
        const isOpen = oppna.has(i);
        const knappId = `${kategori.id}-fraga-${i}`;
        const svarId = `${kategori.id}-svar-${i}`;
        return (
          <li key={item.q} className="border-b border-slate-200">
            <h3 className="m-0">
              <button
                id={knappId}
                type="button"
                onClick={() => vaxla(i)}
                aria-expanded={isOpen}
                aria-controls={svarId}
                className="group w-full flex items-center justify-between gap-5 sm:gap-6 py-5 sm:py-6 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2a72b5] focus-visible:ring-offset-2 rounded-sm"
              >
                <span
                  className={`text-[17px] sm:text-lg font-semibold leading-snug transition-colors ${isOpen ? 'text-[#2a72b5]' : 'text-[#0a233d] group-hover:text-[#2a72b5]'}`}
                >
                  {item.q}
                </span>
                <span
                  className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-colors duration-200"
                  style={{ backgroundColor: isOpen ? NAV_BG : SKY_SURFACE, color: isOpen ? '#ffffff' : NAV_BG }}
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`w-4 h-4 transition-transform duration-200 motion-reduce:transition-none ${isOpen ? 'rotate-45' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </button>
            </h3>
            <div
              id={svarId}
              role="region"
              aria-labelledby={knappId}
              inert={!isOpen}
              className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
            >
              <div className="overflow-hidden">
                <div className="pb-6 pr-4 sm:pr-12 space-y-3 max-w-[62ch]">
                  {item.a.split('\n\n').map((stycke) => (
                    <p key={stycke} className="text-slate-600 text-[15px] sm:text-base leading-relaxed">{stycke}</p>
                  ))}
                  {item.lankar && item.lankar.length > 0 && (
                    <p className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] sm:text-base">
                      {item.lankar.map((l) => (
                        <Link key={l.href} href={l.href} className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                          {l.text}
                        </Link>
                      ))}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Snabblänkar till kategorierna. Markerar den kategori man läser just nu.
 * `variant="lista"` är sidomenyn på dator, `variant="flikar"` raden på mobil.
 */
export function Kategorilankar({
  kategorier,
  variant,
}: {
  kategorier: { id: string; titel: string }[];
  variant: 'lista' | 'flikar';
}) {
  const [aktiv, setAktiv] = useState<string>(kategorier[0]?.id ?? '');

  useEffect(() => {
    const sektioner = kategorier
      .map((k) => document.getElementById(k.id))
      .filter((el): el is HTMLElement => el !== null);
    if (sektioner.length === 0) return;

    // Aktiv är den sista kategorin vars början har passerat en linje en bit
    // under den fasta menyn. (En IntersectionObserver valde den översta
    // sektionen som syntes alls, så efter ett hopp till "Priset" stod
    // "Tjänsten" kvar som aktiv så länge dess sista fråga skymtade.)
    const LINJE = 180;
    let ram = 0;
    const uppdatera = () => {
      ram = 0;
      let nu = sektioner[0].id;
      for (const s of sektioner) {
        if (s.getBoundingClientRect().top <= LINJE) nu = s.id;
      }
      // Längst ner kan sista kategorin vara för kort för att nå linjen.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        const sista = sektioner[sektioner.length - 1];
        if (sista.getBoundingClientRect().top < window.innerHeight) nu = sista.id;
      }
      setAktiv(nu);
    };
    const vidScroll = () => {
      if (!ram) ram = requestAnimationFrame(uppdatera);
    };
    uppdatera();
    window.addEventListener('scroll', vidScroll, { passive: true });
    window.addEventListener('resize', vidScroll);
    return () => {
      window.removeEventListener('scroll', vidScroll);
      window.removeEventListener('resize', vidScroll);
      if (ram) cancelAnimationFrame(ram);
    };
  }, [kategorier]);

  if (variant === 'flikar') {
    return (
      <nav aria-label="Kategorier" className="-mx-4 sm:-mx-6 px-4 sm:px-6 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ul className="flex gap-2 w-max py-3">
          {kategorier.map((k) => {
            const arAktiv = aktiv === k.id;
            return (
              <li key={k.id}>
                <a
                  href={`#${k.id}`}
                  aria-current={arAktiv ? 'true' : undefined}
                  className="inline-flex items-center h-10 px-4 rounded-full text-[14px] font-semibold whitespace-nowrap transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2a72b5] focus-visible:ring-offset-2"
                  style={arAktiv
                    ? { backgroundColor: NAV_BG, color: '#ffffff' }
                    : { backgroundColor: SKY_SURFACE, color: NAV_BG }}
                >
                  {k.titel}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  return (
    <nav aria-label="Kategorier">
      <ul className="space-y-1 border-l-2 border-slate-200">
        {kategorier.map((k) => {
          const arAktiv = aktiv === k.id;
          return (
            <li key={k.id}>
              <a
                href={`#${k.id}`}
                aria-current={arAktiv ? 'true' : undefined}
                className={`block -ml-[2px] pl-4 py-2 border-l-2 text-[16px] font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2a72b5] rounded-r-sm ${arAktiv ? 'border-[#0a233d] text-[#0a233d]' : 'border-transparent text-slate-500 hover:text-[#2a72b5]'}`}
              >
                {k.titel}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
