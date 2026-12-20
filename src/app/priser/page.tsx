import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { BRAND } from '@/components/Logo';
import { BildSektion, Svang } from '@/components/BildSektion';
import { Arspris } from '@/components/Arspris';
import { packages } from '@/data/packages';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { PrisFaq } from './PrisFaq';

// Sitelänken "Priser" i annonserna landar här. Besökaren vill veta vad det
// kostar och vad som ingår, så priset står redan i rubriken. Samma uttryck som
// Om oss: mörkblå hero med foto och svängd kant, sedan vita och ljusblå
// sektioner om vartannat. Inga etiketter ovanför rubrikerna.

export const metadata: Metadata = {
  title: 'Priser – 399 kr/mån, allt ingår | Enkla Bokslut',
  description:
    'Bokföring, moms, förenklat årsbokslut, NE-bilaga och deklaration för enskild firma till fast pris: 399 kr/mån exkl. moms, 4 788 kr för hela året. Inga tillval eller timarvoden.',
  alternates: { canonical: 'https://enklabokslut.se/priser' },
  openGraph: {
    type: 'website',
    locale: 'sv_SE',
    siteName: 'Enkla Bokslut',
    url: 'https://enklabokslut.se/priser',
    title: 'Priser – 399 kr/mån, allt ingår | Enkla Bokslut',
    description:
      'Bokföring, moms, förenklat årsbokslut, NE-bilaga och deklaration för enskild firma till fast pris: 399 kr/mån exkl. moms.',
    images: [{ url: '/loggautantext.png', width: 1200, height: 630, alt: 'Enkla Bokslut' }],
  },
};

// baraArsbetalning() hänger på datumet. Sidan byggs om varje timme så att den
// byter till månadsvalet av sig själv när årsbetalningsperioden är slut.
export const revalidate = 3600;

const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const SKY = BRAND.sky;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;

const pkg = packages[0];
const MANAD = pkg.price;
const AR = pkg.yearlyPrice;
const AR_TEXT = AR.toLocaleString('sv');

const ingar = [
  { title: 'Löpande bokföring', body: 'Vi bokför dina kvitton, fakturor och kontoutdrag under året.' },
  { title: 'Moms', body: 'Vi sköter momsen och lämnar in momsdeklarationerna i tid.' },
  { title: 'Förenklat årsbokslut', body: 'Årsbokslutet görs enligt reglerna för förenklat årsbokslut (K1).' },
  { title: 'NE-bilaga och deklaration', body: 'Vi gör NE-bilagan och din deklaration.' },
  { title: 'Inlämning till Skatteverket', body: 'Vi skickar in allt före varje deadline.' },
  { title: 'Granskning', body: 'En redovisningskonsult granskar allt innan det skickas in.' },
  { title: 'Inget bokföringsprogram', body: 'Du mejlar in underlagen. Ett foto med mobilen räcker.' },
  { title: 'Frågor när något är oklart', body: 'Är något otydligt hör vi av oss. Vi gissar aldrig i din bokföring.' },
];

const passar = [
  'Du driver enskild firma',
  'Du har inga anställda',
  'Du omsätter högst 3 miljoner kronor om året',
  'Du vill ha bokföring, moms och deklaration skött till ett fast pris',
  'Du vill att någon frågar dig när något är oklart',
];

const passarInte = [
  'Du driver aktiebolag eller handelsbolag',
  'Du har anställda och behöver lönehantering',
  'Du omsätter mer än 3 miljoner kronor om året',
  'Din verksamhet har komplexa skatte- eller momsregler, till exempel skogsbruk eller taxi',
  'Du vill ha löpande rådgivning utöver bokföring och deklaration',
];

// Kopierade ur startsidans frågor (landingFaqItems i src/app/page.tsx).
function prisFragor(): { q: string; a: string }[] {
  return [
    {
      q: 'Hur kan det vara så billigt?',
      a: 'Vi gör bara en sak: bokföring och bokslut för enskilda firmor som följer de förenklade reglerna. Därför kan vi standardisera arbetet och automatisera moment som annars görs för hand.\n\nAll bokföring och varje deklaration granskas ändå av en redovisningskonsult innan något skickas till Skatteverket.',
    },
    {
      q: 'Kan jag avsluta när jag vill?',
      a: 'Ja. Det finns ingen bindningstid, så du kan avsluta när du vill.',
    },
  ];
}

function Bock({ color = GREEN }: { color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Ikon({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Priskortet, som på startsidan (#packages): mörk botten, priset och när man betalar. */
function Priskort({ endastAr }: { endastAr: boolean }) {
  return (
    <div className="rounded-3xl overflow-hidden" style={{ backgroundColor: NAV_BG, boxShadow: `0 20px 48px ${NAV_BG}33` }}>
      <div className="px-6 sm:px-8 pt-6">
        <span className="px-3 py-1 text-xs font-bold rounded-full" style={{ backgroundColor: MINT_SURFACE, color: GREEN }}>
          Allt ingår
        </span>
      </div>

      <div className="p-6 sm:p-8">
        <div className="mb-6 pb-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
          {endastAr ? (
            <>
              <h3 className="text-xl font-bold mb-1 text-white">Årsabonnemang</h3>
              <p className="text-sm mb-5 text-white/55">Allt för hela året – bokföring, moms, bokslut och deklaration.</p>
              <Arspris manad={MANAD} ar={AR} accent={SKY} />
            </>
          ) : (
            <>
              <h3 className="text-xl font-bold mb-1 text-white">Välj hur du betalar</h3>
              <p className="text-sm mb-5 text-white/55">Samma tjänst och samma pris, månadsvis eller årsvis.</p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Månadsvis', pris: String(MANAD), enhet: 'kr/mån' },
                  { label: 'Årsvis', pris: AR_TEXT, enhet: 'kr/år' },
                ].map((alt) => (
                  <div
                    key={alt.label}
                    className="rounded-xl px-4 py-4"
                    style={{ backgroundColor: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.14)' }}
                  >
                    <p className="text-sm font-semibold text-white/70">{alt.label}</p>
                    <p className="mt-2 text-3xl sm:text-4xl font-extrabold leading-none text-white whitespace-nowrap">{alt.pris}</p>
                    <p className="mt-1.5 text-sm font-semibold" style={{ color: SKY }}>{alt.enhet}</p>
                    <p className="text-xs text-white/40">exkl. moms</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div
          className="flex items-start gap-3 rounded-xl px-4 py-3.5 mb-7"
          style={{ backgroundColor: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.14)' }}
        >
          <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="rgba(255,255,255,0.85)" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div>
            <p className="text-sm font-bold text-white leading-snug">{endastAr ? 'Du betalar inget nu' : 'Ingen bindningstid'}</p>
            <p className="text-xs text-white/60 leading-snug mt-0.5">
              {endastAr
                ? `Hela årets ${AR_TEXT} kr faktureras efter att bokslut och firmans deklaration är inlämnade.`
                : 'Månadsvis dras automatiskt varje månad. Årsvis faktureras först efter att bokslut och firmans deklaration är inlämnade.'}
            </p>
          </div>
        </div>

        <Link
          href="/?start=bli-kund&k=priser"
          className="block w-full text-center font-bold py-4 rounded-xl transition-colors duration-200 text-[15px] bg-white hover:bg-[#eaf2f8]"
          style={{ color: NAV_BG }}
        >
          Kom igång
        </Link>
        <p className="text-center text-xs text-white/40 mt-4">
          {endastAr ? 'Ingen betalning idag • Faktura efter att bokslut och firmans deklaration är inlämnade' : 'Ingen bindningstid • Avsluta när du vill'}
        </p>
      </div>
    </div>
  );
}

export default function PriserPage() {
  const endastAr = baraArsbetalning();
  const fragor = prisFragor();

  const heroFakta = endastAr
    ? ['Exklusive moms', `${AR_TEXT} kr för hela året`, 'Faktura efter att bokslut och firmans deklaration är inlämnade']
    : ['Exklusive moms', 'Månadsvis eller årsvis', 'Ingen bindningstid'];

  const betalSteg = endastAr
    ? [
        { title: 'Du blir kund', body: 'Du svarar på några korta frågor och skapar ett konto. Du betalar ingenting nu.' },
        { title: 'Vi bokför under året', body: 'Du mejlar in underlagen när det passar dig. Vi bokför dem och sköter momsen.' },
        { title: 'Bokslut och deklaration lämnas in', body: 'Vi gör årsbokslutet, NE-bilagan och deklarationen och lämnar in dem till Skatteverket.' },
        { title: 'Då kommer fakturan', body: `En faktura på ${AR_TEXT} kr exkl. moms för hela året, inte en per månad.` },
      ]
    : [
        { title: 'Du blir kund', body: 'Du svarar på några korta frågor, skapar ett konto och väljer månadsvis eller årsvis.' },
        { title: 'Vi bokför under året', body: 'Du mejlar in underlagen när det passar dig. Vi bokför dem och sköter momsen.' },
        { title: 'Bokslut och deklaration lämnas in', body: 'Vi gör årsbokslutet, NE-bilagan och deklarationen och lämnar in dem till Skatteverket.' },
        { title: 'Du betalar som du valt', body: `Månadsvis dras ${MANAD} kr varje månad. Årsvis faktureras ${AR_TEXT} kr efter att bokslut och firmans deklaration är inlämnade.` },
      ];

  return (
    <div className="bg-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: fragor.map((item) => ({
              '@type': 'Question',
              name: item.q,
              acceptedAnswer: { '@type': 'Answer', text: item.a.replace(/\n\n/g, ' ') },
            })),
          }),
        }}
      />

      {/* ══════════════════════════════════════════
          HERO
          Priset står i rubriken, så att den som klickat på "Priser" i annonsen
          får svaret direkt. Fotot är speglat så att snickaren vänder sig mot
          texten och står utanför den svängda kanten.
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden flex flex-col lg:block lg:h-[520px] xl:h-[560px]" style={{ backgroundColor: NAV_BG }}>
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-10 sm:pt-14 sm:pb-12 lg:pt-[72px] xl:pt-20 lg:pb-0">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[36rem]">
            {MANAD} kr i månaden. Allt&nbsp;ingår.
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[30rem] xl:max-w-[34rem]">
            Bokföring, moms, förenklat årsbokslut, NE-bilaga och deklaration för din enskilda firma, till ett fast pris. Inga paket, tillval eller timarvoden.
          </p>
          <ul className="mt-5 lg:mt-6 flex flex-col sm:flex-row sm:flex-wrap gap-x-6 gap-y-2 max-w-[34rem] lg:max-w-[30rem] xl:max-w-[36rem]">
            {heroFakta.map((f) => (
              <li key={f} className="flex items-center gap-2 text-[15px] font-medium text-white/80">
                <svg viewBox="0 0 24 24" className="flex-shrink-0 w-4 h-4" fill="none" stroke={SKY} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                {f}
              </li>
            ))}
          </ul>
          <div className="flex flex-row gap-3 mt-8 lg:mt-9">
            <Link
              href="/?start=bli-kund&k=priser"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
              style={{ backgroundColor: ACCENT, color: NAV_BG }}
            >
              Kom igång
            </Link>
            <Link
              href="/#kontakta-oss"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 border-white/80 text-white text-[16px] font-semibold whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
            >
              Ställ en fråga
            </Link>
          </div>
        </div>

        <div className="relative h-[260px] sm:h-[380px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[52%]">
          <Image
            src="/bilder/billigt-snickare-hd.jpg"
            alt="Snickare med hörselskydd som märker upp en bräda i verkstaden"
            fill
            priority
            sizes="(min-width: 1024px) 1774px, (min-width: 640px) 100vw, 140vw"
            quality={90}
            className="object-cover object-[0%_30%] -scale-x-100"
          />
          <Svang color={NAV_BG} className="hidden lg:block w-[30%]" />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          VAD INGÅR + PRISKORTET
          Som startsidans prissektion: vad man får till vänster, kortet till höger.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 lg:gap-16 xl:gap-20 items-start">
          <div>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Ett abonnemang. Allt det här ingår.
            </h2>
            <p className="mt-4 max-w-[60ch] text-slate-600 text-base sm:text-lg leading-relaxed">
              Det finns bara ett abonnemang, utan paket, tillval eller dolda kostnader. Du mejlar in dina underlag, vi sköter resten.
            </p>
            <ul className="mt-10 grid sm:grid-cols-2 gap-x-8 gap-y-6">
              {ingar.map((item) => (
                <li key={item.title} className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full mt-0.5 flex items-center justify-center" style={{ backgroundColor: MINT_SURFACE }}>
                    <svg className="w-3.5 h-3.5" fill="none" stroke={GREEN} viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                  </span>
                  <div>
                    <h3 className="text-[16px] font-bold" style={{ color: NAV_BG }}>{item.title}</h3>
                    <p className="mt-1 text-slate-600 text-[15px] leading-relaxed">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div id="pris" className="w-full max-w-md mx-auto lg:max-w-none scroll-mt-24 lg:scroll-mt-28">
            <Priskort endastAr={endastAr} />
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SÅ BETALAR DU
          Fyra steg i rad på dator, med en linje mellan siffrorna (som Om oss).
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            {endastAr ? 'Du betalar när jobbet är gjort' : 'Så betalar du'}
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            {endastAr
              ? 'Du betalar ingenting när du blir kund. Fakturan för hela året kommer först efter att bokslut och firmans deklaration är inlämnade.'
              : `Du väljer själv om du vill betala ${MANAD} kr i månaden eller ${AR_TEXT} kr för hela året. Ingen bindningstid.`}
          </p>

          <ol className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10">
            {betalSteg.map((s, i) => (
              <li key={s.title} className="relative">
                {i < betalSteg.length - 1 && (
                  <span className="hidden lg:block absolute top-[18px] left-12 right-0 h-px bg-slate-200" aria-hidden="true" />
                )}
                <span
                  className="relative w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-bold text-white"
                  style={{ backgroundColor: i === betalSteg.length - 1 ? GREEN : NAV_BG }}
                >
                  {i + 1}
                </span>
                <h3 className="mt-5 font-bold text-[17px]" style={{ color: NAV_BG }}>{s.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{s.body}</p>
              </li>
            ))}
          </ol>

          {endastAr && (
            <div className="mt-14 rounded-2xl p-7 sm:p-9 max-w-3xl bg-white">
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Varför bara årsbetalning?</h3>
              <p className="mt-3 text-slate-600 text-base leading-relaxed">
                Bokslutet och deklarationen gäller hela kalenderåret, så det är hela året vi tar betalt för. Du får en faktura per år i stället för en varje månad, och den kommer först efter att bokslut och firmans deklaration är inlämnade.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* ══════════════════════════════════════════
          PASSAR / PASSAR INTE
          Listorna är desamma som på Om oss.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Gäller priset din firma?
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Priset bygger på att alla våra kunder har samma sorts firma. Vi säger hellre rakt från början om vi inte passar dig.
          </p>

          <div className="mt-10 grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Vi passar dig om</h3>
              <ul className="mt-6 space-y-3.5">
                {passar.map((p) => (
                  <li key={p} className="flex gap-3">
                    <Bock />
                    <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/?start=bli-kund&k=priser"
                className="mt-8 inline-flex items-center justify-center h-12 px-7 rounded-lg font-bold text-white transition-colors duration-200 hover:bg-[#123250]"
                style={{ backgroundColor: NAV_BG }}
              >
                Kom igång
              </Link>
            </div>

            <div className="rounded-2xl p-7 sm:p-9 border border-[#d5e2f2]">
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Välj hellre en annan byrå om</h3>
              <ul className="mt-6 space-y-3.5">
                {passarInte.map((p) => (
                  <li key={p} className="flex gap-3">
                    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5 text-slate-400" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
                      <path d="M7 7l10 10M17 7L7 17" />
                    </svg>
                    <span className="text-[16px] leading-relaxed text-slate-600">{p}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-8 text-[15px] text-slate-600">
                Osäker på om du passar?{' '}
                <Link href="/#kontakta-oss" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                  Ställ en fråga
                </Link>
                , så får du svaret på mejlen direkt.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          FRÅGOR OM PRISET
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-10 lg:gap-20">
          <div>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Frågor om priset
            </h2>
            <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed max-w-md">
              Hittar du inte svaret här kan du ställa din fråga, så får du svaret på mejlen direkt.
            </p>
            <Link
              href="/#kontakta-oss"
              className="mt-6 inline-flex items-center gap-2 text-[15px] font-semibold underline underline-offset-4 decoration-1 hover:decoration-2"
              style={{ color: BLUE }}
            >
              Ställ en fråga
            </Link>
            <Link
              href="/prisforklaring"
              className="mt-3 flex items-center gap-2 text-[15px] font-semibold underline underline-offset-4 decoration-1 hover:decoration-2"
              style={{ color: BLUE }}
            >
              Därför är priset så lågt
            </Link>
          </div>
          <PrisFaq items={fragor} />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          AVSLUTANDE CTA
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl px-6 py-10 sm:px-12 sm:py-14" style={{ backgroundColor: NAV_BG }}>
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-bold leading-[1.15] tracking-[-0.01em] text-white max-w-[34rem]">
            Lämna bokföringen till oss
          </h2>
          <p className="mt-4 text-[17px] lg:text-[18px] leading-relaxed text-white/85 max-w-[36rem]">
            Svara på några korta frågor så ser du direkt om Enkla Bokslut passar din firma. Har du en fråga först får du svaret på mejlen direkt.
          </p>
          <div className="flex flex-row gap-3 mt-8 lg:mt-9 max-w-md sm:max-w-none">
            <Link
              href="/?start=bli-kund&k=priser"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
              style={{ backgroundColor: ACCENT, color: NAV_BG }}
            >
              Kom igång
            </Link>
            <Link
              href="/#kontakta-oss"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 border-white/80 text-white text-[16px] font-semibold whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
            >
              Ställ en fråga
            </Link>
          </div>
          <p className="mt-6 text-[14px] text-white/55">
            {endastAr
              ? `${MANAD} kr/mån exkl. moms · ${AR_TEXT} kr för hela året · Faktura efter att bokslut och firmans deklaration är inlämnade`
              : `${MANAD} kr/mån exkl. moms · Månadsvis eller årsvis · Ingen bindningstid`}
          </p>
          </div>
        </div>
      </section>
    </div>
  );
}
