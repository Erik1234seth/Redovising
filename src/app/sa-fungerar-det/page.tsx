import type { Metadata } from 'next';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';

// Sitelänk i Google Ads: "Så fungerar det – Mejla in dina underlag, vi sköter
// resten". Besökaren ska förstå tjänsten utan att scrolla: kort rubrik och
// direkt under den tre stora steg. Ingen hero med foto — stegen ÄR toppen.
// Enkelt språk, inga facktermer utan förklaring. Texterna bygger på stegen på
// startsidan och /om-oss, FAQ:n och guiderna — inget annat utlovas.

const TITEL = 'Så fungerar det | Enkla Bokslut';
const BESKRIVNING =
  'Du mejlar in kvitton, fakturor och kontoutdrag. Vi bokför, gör momsen, årsbokslutet och NE-bilagan och lämnar in deklarationen till Skatteverket. För enskilda firmor utan anställda.';
const URL = 'https://enklabokslut.se/sa-fungerar-det';

export const metadata: Metadata = {
  title: TITEL,
  description: BESKRIVNING,
  alternates: { canonical: URL },
  openGraph: {
    type: 'website',
    locale: 'sv_SE',
    url: URL,
    siteName: 'Enkla Bokslut',
    title: TITEL,
    description: BESKRIVNING,
  },
};

const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;

/** De tre stegen. Bara det första är kundens. */
const steg = [
  {
    vem: 'Du',
    title: 'Skicka in dina kvitton',
    body: 'Ta ett foto med mobilen och mejla det till oss, eller ladda upp det i appen. Fakturor och kontoutdrag går också bra.',
    icon: (
      <>
        <rect x="6.5" y="2.5" width="11" height="19" rx="2.2" />
        <path d="M10.5 18.5h3" />
        <path d="M9.5 7.5h5M9.5 10.5h5M9.5 13.5h3" />
      </>
    ),
  },
  {
    vem: 'Vi',
    title: 'Vi bokför allt',
    body: 'Vi lägger in allt i din bokföring och gör momsen. Är något oklart frågar vi dig – vi gissar aldrig.',
    icon: (
      <>
        <path d="M7 3h7l4 4v14H7z" />
        <path d="M14 3v4h4" />
        <path d="M10 13.5l2 2 3.5-4" />
      </>
    ),
  },
  {
    vem: 'Vi',
    title: 'Vi lämnar in till Skatteverket',
    body: 'Vi gör bokslutet och deklarationen och skickar in i tid. En redovisningskonsult har granskat allt först.',
    icon: (
      <>
        <path d="M3 21h18M5 21V10M19 21V10M9.5 21V10M14.5 21V10" />
        <path d="M2.5 10L12 4l9.5 6z" />
      </>
    ),
  },
];

const viGor = [
  'Bokföring',
  'Momsdeklarationer',
  'Årsbokslut',
  'NE-bilaga',
  'Deklarationen till Skatteverket',
  'Vi säger till om något saknas',
];

const kopplingar = [
  { title: 'Bank', href: '/bankkoppling' },
  { title: 'Zettle', href: '/kassasystem/zettle' },
  { title: 'Shopify', href: '/kassasystem/shopify' },
];

const aret = [
  { title: 'Under året', body: 'Du skickar in kvitton när det passar dig. Vi bokför och gör momsen i tid.' },
  { title: 'När året är slut', body: 'Vi ber om det sista vi behöver och gör bokslutet och deklarationen.' },
  { title: 'Senast 2 maj', body: 'Vi lämnar in deklarationen till Skatteverket. Klart för det året.' },
];

function Ikon({ children, className = 'w-6 h-6' }: { children: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function Bock({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`flex-shrink-0 ${className}`} fill="none" stroke={GREEN} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** Pil mellan stegen: nedåt på mobil, åt höger på dator. */
function Pil() {
  return (
    <span
      className="relative z-10 mx-auto -my-3 lg:my-0 lg:mx-0 lg:absolute lg:top-1/2 lg:-right-[26px] lg:-translate-y-1/2 w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-[0_4px_14px_rgba(10,35,61,0.10)]"
      style={{ color: BLUE }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="w-5 h-5 rotate-90 lg:rotate-0" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </span>
  );
}

const PRIMAR =
  'flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200';

export default function SaFungerarDetPage() {
  return (
    <div className="bg-white">

      {/* ══════════════════════════════════════════
          TOPP + STEGEN
          Rubriken är kort så att alla tre stegen syns direkt på dator och
          åtminstone de två första på mobil.
      ══════════════════════════════════════════ */}
      <section className="pt-10 pb-16 sm:pt-14 sm:pb-20" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h1 className="text-[32px] sm:text-[42px] lg:text-[48px] font-bold leading-[1.1] tracking-[-0.02em]" style={{ color: NAV_BG }}>
              Så fungerar det
            </h1>
            <p className="mt-3 sm:mt-4 text-[17px] sm:text-[19px] leading-relaxed text-slate-600">
              Tre steg. Du gör det första – vi gör resten.
            </p>
          </div>

          <ol className="mt-8 sm:mt-11 flex flex-col lg:grid lg:grid-cols-3 lg:gap-[52px]">
            {steg.map((s, i) => {
              const du = s.vem === 'Du';
              return (
                <li key={s.title} className="relative flex flex-col">
                  <div
                    className={`relative h-full rounded-3xl p-6 sm:p-7 lg:p-8 flex gap-5 lg:flex-col lg:gap-0 ${du ? '' : 'bg-white'} shadow-[0_10px_34px_rgba(10,35,61,0.08)]`}
                    style={du ? { backgroundColor: NAV_BG } : undefined}
                  >
                    <div className="flex-shrink-0 relative">
                      <span
                        className="w-16 h-16 lg:w-[72px] lg:h-[72px] rounded-2xl flex items-center justify-center"
                        style={du ? { backgroundColor: ACCENT, color: NAV_BG } : { backgroundColor: SKY_SURFACE, color: NAV_BG }}
                      >
                        <Ikon className="w-8 h-8 lg:w-9 lg:h-9">{s.icon}</Ikon>
                      </span>
                      <span
                        className="absolute -top-2 -left-2 w-7 h-7 rounded-full flex items-center justify-center text-[13px] font-bold border-2"
                        style={du
                          ? { backgroundColor: 'white', color: NAV_BG, borderColor: NAV_BG }
                          : { backgroundColor: NAV_BG, color: 'white', borderColor: 'white' }}
                      >
                        {i + 1}
                      </span>
                    </div>
                    <div className="min-w-0 lg:mt-6">
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-[12.5px] font-bold"
                        style={du
                          ? { backgroundColor: 'rgba(113,163,242,0.18)', color: ACCENT }
                          : { backgroundColor: MINT_SURFACE, color: GREEN }}
                      >
                        {du ? 'Det här gör du' : 'Det här gör vi'}
                      </span>
                      <h2
                        className={`mt-2.5 text-[20px] lg:text-[22px] font-bold leading-snug ${du ? 'text-white' : ''}`}
                        style={du ? undefined : { color: NAV_BG }}
                      >
                        {s.title}
                      </h2>
                      <p className={`mt-2 text-[15.5px] lg:text-[16px] leading-relaxed ${du ? 'text-white/80' : 'text-slate-600'}`}>
                        {s.body}
                      </p>
                    </div>
                  </div>
                  {i < steg.length - 1 && <Pil />}
                </li>
              );
            })}
          </ol>

          <div className="mt-10 sm:mt-12 flex flex-col items-center text-center">
            <p className="text-[17px] sm:text-[18px] font-semibold" style={{ color: NAV_BG }}>
              Det är allt. Du behöver inte kunna bokföring.
            </p>
            <div className="mt-5 w-full sm:w-auto flex flex-row gap-3">
              <Link href="/?start=bli-kund&k=sa-fungerar-det" className={`${PRIMAR} text-white hover:opacity-90`} style={{ backgroundColor: NAV_BG }}>
                Kom igång
              </Link>
              <Link
                href="/#kontakta-oss"
                className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 text-[15px] sm:text-[16px] font-semibold whitespace-nowrap bg-white transition-colors duration-200 hover:bg-slate-50"
                style={{ borderColor: NAV_BG, color: NAV_BG }}
              >
                Ställ en fråga
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          ALLT VI GÖR + KOPPLINGAR
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid gap-6 md:grid-cols-2">
          <div className="rounded-3xl p-7 sm:p-9 border border-[#d5e2f2]">
            <h2 className="text-[24px] sm:text-[28px] font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Det här ingår
            </h2>
            <p className="mt-2 text-slate-600 text-[16px]">Allt för en enskild firma, för ett fast pris.</p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {viGor.map((p) => (
                <li key={p} className="flex items-center gap-2.5">
                  <Bock />
                  <span className="text-[16px] font-semibold" style={{ color: NAV_BG }}>{p}</span>
                </li>
              ))}
            </ul>
            <Link href="/priser" className="mt-7 inline-block text-[15px] font-semibold underline underline-offset-4" style={{ color: BLUE }}>
              Se priset
            </Link>
          </div>

          <div className="rounded-3xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
            <h2 className="text-[24px] sm:text-[28px] font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Ännu enklare: koppla banken
            </h2>
            <p className="mt-2 text-slate-600 text-[16px] leading-relaxed">
              Koppla din bank eller kassa en gång i appen. Sedan kommer transaktionerna in av sig själva varje morgon. Vi kan bara läsa – aldrig flytta pengar.
            </p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              {kopplingar.map((k) => (
                <Link
                  key={k.title}
                  href={k.href}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[15px] font-semibold transition-shadow hover:shadow-[0_4px_14px_rgba(10,35,61,0.10)]"
                  style={{ color: NAV_BG }}
                >
                  {k.title}
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke={BLUE} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </Link>
              ))}
            </div>
            <p className="mt-6 text-[15px] text-slate-600">
              Vill du hellre mejla?{' '}
              <Link href="/sa-skickar-du-in" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                Så skickar du in
              </Link>
            </p>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          ÅRET
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-[28px] sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Så ser året ut
          </h2>
          <p className="mt-3 text-slate-600 text-[16px] sm:text-lg">Du behöver inte hålla koll på datum. Det gör vi.</p>

          <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
            {aret.map((fas, i) => (
              <li key={fas.title} className="relative pl-8 md:pl-0 md:pt-8">
                <span className="absolute left-0 top-1.5 bottom-0 w-0.5 md:top-0 md:bottom-auto md:right-0 md:w-auto md:h-0.5 bg-[#c9daef]" aria-hidden="true" />
                <span
                  className="absolute -left-[7px] top-1 w-4 h-4 rounded-full border-[3px] md:left-0 md:-top-[7px]"
                  style={{ borderColor: NAV_BG, backgroundColor: i === aret.length - 1 ? NAV_BG : SKY_SURFACE }}
                  aria-hidden="true"
                />
                <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>{fas.title}</h3>
                <p className="mt-2 text-slate-600 text-[16px] leading-relaxed max-w-[36ch]">{fas.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          CTA
          Mörkblått kort på vit yta, så att det inte flyter ihop med sidfoten.
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl px-6 py-11 sm:px-12 sm:py-14 lg:px-16 lg:flex lg:items-center lg:justify-between lg:gap-12" style={{ backgroundColor: NAV_BG }}>
            <div>
              <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
              <h2 className="text-[28px] sm:text-4xl font-bold leading-tight tracking-[-0.01em] text-white max-w-[36rem]">
                Lämna över bokföringen till oss
              </h2>
              <p className="mt-4 text-[17px] leading-relaxed text-white/85 max-w-[34rem]">
                Svara på några frågor om din firma, eller ställ en fråga först så får du svaret på mejlen. Ingen bindningstid.
              </p>
            </div>
            <div className="mt-8 lg:mt-0 lg:flex-shrink-0 flex flex-row gap-3">
              <Link href="/?start=bli-kund&k=sa-fungerar-det" className={`${PRIMAR} hover:bg-[#8db6f5]`} style={{ backgroundColor: ACCENT, color: NAV_BG }}>
                Kom igång
              </Link>
              <Link
                href="/#kontakta-oss"
                className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 border-white/80 text-white text-[15px] sm:text-[16px] font-semibold whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
              >
                Ställ en fråga
              </Link>
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}
