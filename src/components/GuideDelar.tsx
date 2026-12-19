import type { ReactNode } from 'react';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';

// Gemensamma delar för guiderna /bankkoppling, /kassasystem/zettle och
// /kassasystem/shopify, så att de ser ut som en serie. Samma uttryck som
// /vanliga-fragor och /sa-fungerar-det: lägre mörkblå hero med accentstreck
// (utan foto), sedan vita och ljusblå sektioner om vartannat och ett mörkblått
// CTA-kort på ljusblå yta sist. Inga etiketter ovanför rubrikerna.

const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;

/** Kundappen. Sidan heter "Bank & kopplingar" i sidomenyn (rutten /integrationer). */
export const APP_URL = 'https://app.enklabokslut.se';

export type GuideSteg = {
  title: string;
  body: string;
  /** Lyfts fram i en egen ruta under steget, t.ex. att vi bara får läsa. */
  trygg?: string;
};

export type GuideFakta = { title: string; body: string; icon: ReactNode };

export type GuideLank = { href: string; text: string };

export function Ikon({ children, className = 'w-6 h-6' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Ikoner som återkommer i guiderna. */
export const ikoner = {
  klocka: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  las: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  sol: <><circle cx="12" cy="12" r="3.5" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></>,
  kalender: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  hamtaOm: <><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 20v-4h-4" /></>,
  bakat: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M12 8v4l2.5 1.5" /></>,
  verifikation: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M10 13.5l2 2 3.5-4" /></>,
  inbox: <><path d="M3.5 13.5l2.3-7.2A2 2 0 0 1 7.7 5h8.6a2 2 0 0 1 1.9 1.3l2.3 7.2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5" /></>,
};

/** De tre korta faktaraderna i heron. Samma för alla guider. */
const heroFakta = [
  { text: 'Tar ungefär en minut', icon: ikoner.klocka },
  { text: 'Vi får bara läsa', icon: ikoner.las },
  { text: 'Hämtas varje morgon', icon: ikoner.sol },
];

function Bock() {
  return (
    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5" fill="none" stroke={GREEN} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function GuideHero({ titel, ingress }: { titel: string; ingress: ReactNode }) {
  return (
    <section style={{ backgroundColor: NAV_BG }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-12 sm:pt-14 sm:pb-14 lg:pt-[72px] lg:pb-[72px]">
        <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
        <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[36rem]">
          {titel}
        </h1>
        <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[40rem]">
          {ingress}
        </p>
        <ul className="mt-8 lg:mt-9 flex flex-col sm:flex-row sm:flex-wrap gap-x-8 gap-y-3">
          {heroFakta.map((f) => (
            <li key={f.text} className="flex items-center gap-3 text-[15px] sm:text-[16px] font-semibold text-white">
              <span className="flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center bg-white/10" style={{ color: ACCENT }}>
                <Ikon className="w-5 h-5">{f.icon}</Ikon>
              </span>
              {f.text}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Stegen som en lodrät tidslinje, både på mobil och dator: guiden läses
 * uppifrån och ned medan man klickar sig fram i appen.
 */
export function GuideStegLista({ steg, ingress }: { steg: GuideSteg[]; ingress: string }) {
  return (
    <section className="py-20 sm:py-24 bg-white">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Steg för steg
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">{ingress}</p>

        <ol className="mt-10 sm:mt-12 space-y-5">
          {steg.map((s, i) => (
            <li key={s.title} className="relative flex gap-4 sm:gap-5">
              {i < steg.length - 1 && (
                <span className="absolute left-[19px] top-10 -bottom-5 w-0.5 bg-[#c9daef]" aria-hidden="true" />
              )}
              <span
                className="relative z-10 flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-[16px] font-bold text-white"
                style={{ backgroundColor: NAV_BG }}
              >
                {i + 1}
              </span>
              <div className="flex-1 min-w-0 rounded-2xl p-5 sm:p-6" style={{ backgroundColor: SKY_SURFACE }}>
                <h3 className="font-bold text-[17px] sm:text-[18px] leading-snug" style={{ color: NAV_BG }}>{s.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] sm:text-base leading-relaxed">{s.body}</p>
                {s.trygg && (
                  <div className="mt-4 rounded-xl px-4 py-3.5 flex items-start gap-3" style={{ backgroundColor: MINT_SURFACE }}>
                    <span className="flex-shrink-0 mt-0.5" style={{ color: GREEN }}>
                      <Ikon className="w-5 h-5">{ikoner.las}</Ikon>
                    </span>
                    <p className="text-[15px] leading-relaxed font-medium" style={{ color: NAV_BG }}>{s.trygg}</p>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Vad som hämtas eller bokförs, som en bocklista i ett vitt kort på ljusblå yta. */
export function GuideInnehall({ rubrik, ingress, rader }: { rubrik: string; ingress: string; rader: string[] }) {
  return (
    <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          {rubrik}
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">{ingress}</p>
        <ul className="mt-8 rounded-2xl bg-white p-6 sm:p-8 space-y-3.5 shadow-[0_8px_30px_rgba(10,35,61,0.06)]">
          {rader.map((rad) => (
            <li key={rad} className="flex gap-3">
              <Bock />
              <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{rad}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function GuideBraAttVeta({ fakta }: { fakta: GuideFakta[] }) {
  return (
    <section className="py-20 sm:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Bra att veta
        </h2>
        <ul className="mt-10 grid md:grid-cols-3 gap-x-8 gap-y-9">
          {fakta.map((f) => (
            <li key={f.title}>
              <span className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}>
                <Ikon>{f.icon}</Ikon>
              </span>
              <h3 className="mt-4 text-[17px] font-bold" style={{ color: NAV_BG }}>{f.title}</h3>
              <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{f.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Avslutande CTA: mörkblått kort på ljusblå yta (så att det inte flyter ihop
 * med den mörkblå sidfoten). Två vägar sida vid sida: den som redan är kund
 * går till appen, övriga börjar med Kom igång. Under kortet länkar till de
 * andra guiderna i serien.
 */
export function GuideAvslut({ rubrik, fler }: { rubrik: string; fler: GuideLank[] }) {
  return (
    <section className="py-16 sm:py-20" style={{ backgroundColor: SKY_SURFACE }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl px-6 py-11 sm:px-12 sm:py-14 lg:px-16" style={{ backgroundColor: NAV_BG }}>
          <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
          <h2 className="text-[28px] sm:text-4xl font-bold leading-tight tracking-[-0.01em] text-white max-w-[32rem]">
            {rubrik}
          </h2>

          <div className="mt-9 grid gap-4 sm:grid-cols-2 sm:gap-5 lg:max-w-4xl">
            <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-6 flex flex-col">
              <p className="font-bold text-[17px] text-white">Redan kund?</p>
              <p className="mt-2 text-[15px] leading-relaxed text-white/80">
                Logga in och öppna Bank &amp; kopplingar i sidomenyn.
              </p>
              <div className="mt-auto pt-6">
                <a
                  href={APP_URL}
                  className="flex items-center justify-center h-12 rounded-lg border-2 border-white/80 text-white text-[16px] font-semibold transition-colors duration-200 hover:bg-white/10"
                >
                  Öppna appen
                </a>
              </div>
            </div>
            <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-6 flex flex-col">
              <p className="font-bold text-[17px] text-white">Inte kund än?</p>
              <p className="mt-2 text-[15px] leading-relaxed text-white/80">
                Börja med några frågor om din firma. Ingen bindningstid.
              </p>
              <div className="mt-auto pt-6">
                <Link
                  href="/?start=bli-kund&k=guide"
                  className="flex items-center justify-center h-12 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
                  style={{ backgroundColor: ACCENT, color: NAV_BG }}
                >
                  Kom igång
                </Link>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-8 text-[15px] text-slate-600 leading-relaxed">
          Fler guider:{' '}
          {fler.map((l, i) => (
            <span key={l.href}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              <Link href={l.href} className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                {l.text}
              </Link>
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}
