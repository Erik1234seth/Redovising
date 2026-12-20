import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { BRAND } from '@/components/Logo';
import { BildSektion, Svang } from '@/components/BildSektion';
import { packages } from '@/data/packages';
import { baraArsbetalning } from '@/lib/arsbetalning';

// Prisförklaringen (sitelänk i Google Ads; låg först på /varfor-sa-billigt,
// som omdirigeras hit i next.config.ts). Besökaren tycker att 399 kr i månaden
// låter för bra för att vara sant och letar efter haken. Sidan svarar rakt:
// många byråer är byggda för aktiebolag och prissätter enskilda firmor efter
// det, medan vi är byggda för enskild firma från början. Kontrollen sparar vi
// aldrig på, och sidan säger ärligt vad som inte ingår. Inga påhittade siffror
// om andra byråers priser — bara skillnaden i vad jobbet kräver.

const TITEL = 'Prisförklaring – därför kostar det 399 kr i månaden | Enkla Bokslut';
const BESKRIVNING =
  'Många redovisningsbyråer är byggda för aktiebolag och tar betalt därefter, även av enskilda firmor. Enkla Bokslut är byggt för enskild firma från början. Därför räcker 399 kr i månaden för bokföring, moms, bokslut och deklaration.';
const URL = 'https://enklabokslut.se/prisforklaring';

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

// Raden om årsbetalning byts av sig själv när baraArsbetalning() slår om.
export const revalidate = 3600;

const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;

const PAKET = packages[0];
const MANAD = PAKET.price;
const AR_TEXT = PAKET.yearlyPrice.toLocaleString('sv-SE');

/** Där kostnaden brukar sitta, och hur vi har gjort i stället. */
const jamforelse = [
  { omrade: 'Kunder', vanligt: 'Främst aktiebolag – en enskild firma blir en kund bland andra', vi: 'Bara enskilda firmor utan anställda' },
  { omrade: 'Regler', vanligt: 'Årsredovisningar, K2 och K3, löner och specialfall', vi: 'Förenklat årsbokslut (K1) för alla kunder' },
  { omrade: 'Arbetssätt', vanligt: 'Rutiner och system byggda för bolagens krav', vi: 'Ett flöde byggt för enskild firma' },
  { omrade: 'Rutinjobb', vanligt: 'Mycket görs för hand', vi: 'Det som går att automatisera görs inte för hand' },
  { omrade: 'Pris', vanligt: 'Timarvode eller priser satta för aktiebolagens arbete', vi: `Fast pris, ${MANAD} kr i månaden` },
];

/** Vad bokslutet kräver i ett aktiebolag jämfört med en enskild firma. */
const aktiebolag = [
  'Årsredovisning enligt K2 eller K3',
  'Årsredovisningen ska lämnas in till Bolagsverket',
  'En egen inkomstdeklaration för bolaget',
  'Ofta lön till ägaren och arbetsgivardeklaration varje månad',
  'Regler för utdelning och fåmansbolag',
];

const enskildFirma = [
  'Förenklat årsbokslut (K1)',
  'NE-bilaga i din egen deklaration',
  'Ingen årsredovisning till Bolagsverket',
  'Inga löner när du inte har anställda',
  'Moms som vanligt',
];

const skal: { titel: string; text: React.ReactNode }[] = [
  {
    titel: 'Vi tar bara en sorts kund',
    text: 'Enskilda firmor utan anställda som omsätter högst 3 miljoner kronor om året. Inga löner, inga aktiebolagsregler och inga branscher med egna skatte- och momsregler. Allt vi gör är byggt för just den sortens firma.',
  },
  {
    titel: 'Förenklade regler',
    text: (
      <>
        Enskilda firmor med en omsättning på högst 3 miljoner kronor får upprätta ett förenklat årsbokslut (
        <a
          href="https://www4.skatteverket.se/rattsligvagledning/edition/2025.3/3213.html"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium underline underline-offset-2"
          style={{ color: BLUE }}
        >
          Skatteverket
        </a>
        ). Vi har byggt hela arbetssättet kring de reglerna, så varje bokslut görs på samma sätt.
      </>
    ),
  },
  {
    titel: 'Samma flöde för varje kund',
    text: 'Underlag in, bokföring, moms, bokslut och deklaration. När arbetet följer samma mönster för alla går det snabbt att göra, och det är lätt att se när något avviker.',
  },
  {
    titel: 'Tekniken tar rutinjobbet',
    text: 'Underlagen tas emot och läses in automatiskt, och kopplad bank, Zettle eller Shopify hämtas varje morgon. Moment som går att automatisera görs inte för hand. Tiden läggs i stället på att kontrollera att det blir rätt.',
  },
];

const sparasAldrig = [
  {
    titel: 'En redovisningskonsult granskar allt',
    text: 'All bokföring och varje deklaration granskas innan något skickas till Skatteverket.',
    icon: <><path d="M12 3l7 3v5.5c0 4.4-3 7.9-7 9.5-4-1.6-7-5.1-7-9.5V6l7-3z" /><path d="M8.8 12.2l2.2 2.2 4.3-4.4" /></>,
  },
  {
    titel: 'Vi gissar aldrig',
    text: 'Är något oklart frågar vi dig hellre än att chansa i din bokföring.',
    icon: <><path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z" /><path d="M10 9a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.2" /><path d="M12 13.6v.01" /></>,
  },
  {
    titel: 'Inlämning i tid',
    text: 'Moms, NE-bilaga och deklaration lämnar vi in till Skatteverket före varje deadline.',
    icon: <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /><path d="M9 14.5l2 2 4-4" /></>,
  },
];

const ingarInte = [
  'Löpande rådgivning utöver bokföring och deklaration',
  'Anställda och lönehantering',
  'Aktiebolag och handelsbolag',
  'Firmor som omsätter mer än 3 miljoner kronor om året',
  'Verksamheter med komplexa skatte- eller momsregler, till exempel skogsbruk eller taxi',
];

function Ikon({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function Bock({ color = GREEN }: { color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Kryss() {
  return (
    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5 text-slate-400" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
      <path d="M7 7l10 10M17 7L7 17" />
    </svg>
  );
}

const PRIMAR = 'flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]';
const SEKUNDAR = 'flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 border-white/80 text-white text-[15px] sm:text-[16px] font-semibold whitespace-nowrap transition-colors duration-200 hover:bg-white/10';

export default function PrisforklaringPage() {
  const endastAr = baraArsbetalning();

  return (
    <div className="bg-white">

      {/* ══════════════════════════════════════════
          HERO
          Som /om-oss: mörkblå yta till vänster, foto till höger med svängd kant.
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden flex flex-col lg:block lg:h-[560px] xl:h-[600px]" style={{ backgroundColor: NAV_BG }}>
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-10 sm:pt-14 sm:pb-12 lg:pt-[72px] xl:pt-20 lg:pb-0">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[34rem]">
            Lågt pris. Samma noggrannhet.
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[30rem] xl:max-w-[34rem]">
            Många byråer är byggda för aktiebolag och tar betalt därefter – även när kunden har en enskild firma. Vi är byggda för enskilda firmor från början. Därför räcker {MANAD} kr i månaden.
          </p>
          <div className="flex flex-row gap-3 mt-8 lg:mt-9">
            <Link href="/?start=bli-kund&k=prisforklaring" className={PRIMAR} style={{ backgroundColor: ACCENT, color: NAV_BG }}>
              Kom igång
            </Link>
            <Link href="/priser" className={SEKUNDAR}>
              Se vad som ingår
            </Link>
          </div>
          {/* Sidan är lång; pilen visar att förklaringen finns längre ner. */}
          <a
            href="#forklaring"
            className="group mt-9 lg:mt-11 inline-flex items-center gap-3.5 text-[16px] lg:text-[17px] font-semibold text-white hover:text-white/85 transition-colors"
          >
            <span
              className="w-11 h-11 rounded-full flex items-center justify-center animate-bounce shadow-[0_6px_18px_rgba(113,163,242,0.35)]"
              style={{ backgroundColor: ACCENT, color: NAV_BG }}
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9.5l6 6 6-6" />
              </svg>
            </span>
            Scrolla för hela förklaringen
          </a>
        </div>

        <div className="relative h-[300px] sm:h-[400px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[52%]">
          <Image
            src="/bilder/bransch-bilverkstad-hd.jpg"
            alt="Bilmekaniker som ler mot kameran under motorhuven i sin verkstad"
            fill
            priority
            sizes="(min-width: 1024px) 52vw, 100vw"
            quality={90}
            className="object-cover object-[60%_25%] lg:object-[62%_22%]"
          />
          <Svang color={NAV_BG} className="hidden lg:block w-[30%]" />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          AKTIEBOLAG ≠ ENSKILD FIRMA
          Kärnan i förklaringen: jobbet är mindre, men priset hos många byråer
          är satt för aktiebolag. Scrollpilen i heron hoppar hit.
      ══════════════════════════════════════════ */}
      <section id="forklaring" className="py-20 sm:py-24 bg-white scroll-mt-16 lg:scroll-mt-[72px]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight max-w-3xl" style={{ color: NAV_BG }}>
            Ett aktiebolag och en enskild firma är inte samma jobb
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Många redovisningsbyråer är byggda för aktiebolag – det är där de stora uppdragen finns. Men en enskild firma kräver betydligt mindre arbete. Ändå får många enskilda firmor betala priser som är satta för ett aktiebolag.
          </p>

          <div className="mt-12 grid md:grid-cols-2 gap-5 sm:gap-6">
            <div className="rounded-2xl p-7 sm:p-9 border border-[#d5e2f2]">
              <h3 className="font-bold text-[19px] text-slate-500">Bokslut för ett aktiebolag</h3>
              <ul className="mt-6 space-y-3.5">
                {aktiebolag.map((p) => (
                  <li key={p} className="flex gap-3">
                    <span className="flex-shrink-0 w-1.5 h-1.5 mt-[11px] rounded-full bg-slate-400" aria-hidden="true" />
                    <span className="text-[16px] leading-relaxed text-slate-600">{p}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Bokslut för en enskild firma</h3>
              <ul className="mt-6 space-y-3.5">
                {enskildFirma.map((p) => (
                  <li key={p} className="flex gap-3">
                    <Bock />
                    <span className="text-[16px] font-semibold leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-[14px] text-slate-500">Gäller enskilda firmor som omsätter högst 3 miljoner kronor om året.</p>
            </div>
          </div>

          <p className="mt-10 max-w-3xl text-[19px] sm:text-[22px] font-bold leading-snug" style={{ color: NAV_BG }}>
            Ett förenklat årsbokslut är ett mindre jobb än en årsredovisning. Priset borde spegla det – hos oss gör det det.
          </p>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          JÄMFÖRELSE
          Där kostnaden sitter hos en byrå byggd för aktiebolag.
          Sista raden är det som är lika: kontrollen.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Där kostnaden brukar sitta
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            En byrå byggd för aktiebolag har rutiner, system och timpriser för bolagens krav. När en enskild firma blir kund följer den med i samma maskineri – och får betala därefter. Vi har byggt bort det.
          </p>

          <div className="mt-12 rounded-3xl border border-[#d5e2f2] overflow-hidden bg-white">
            {/* Rubrikrad, bara på dator */}
            <div className="hidden md:grid grid-cols-[minmax(0,2fr)_minmax(0,5fr)_minmax(0,5fr)] text-[14px] font-semibold">
              <div className="px-7 py-4" />
              <div className="px-7 py-4 text-slate-500">En byrå byggd för aktiebolag</div>
              <div className="px-7 py-4" style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}>Enkla Bokslut</div>
            </div>

            <ul>
              {jamforelse.map((r) => (
                <li
                  key={r.omrade}
                  className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,5fr)_minmax(0,5fr)] border-t border-[#d5e2f2] first:border-t-0 md:first:border-t"
                >
                  <div className="px-5 pt-5 md:px-7 md:py-5 text-[13px] md:text-[15px] font-bold uppercase md:normal-case tracking-wider md:tracking-normal text-slate-400 md:text-slate-500">
                    {r.omrade}
                  </div>
                  <div className="px-5 pt-2 md:px-7 md:py-5 flex gap-3 text-[15px] md:text-[16px] leading-relaxed text-slate-500">
                    <Kryss />
                    <span>{r.vanligt}</span>
                  </div>
                  <div className="px-5 pt-2 pb-5 md:px-7 md:py-5 flex gap-3 text-[15px] md:text-[16px] font-semibold leading-relaxed md:bg-[#ecf3fc]" style={{ color: NAV_BG }}>
                    <Bock />
                    <span>{r.vi}</span>
                  </div>
                </li>
              ))}
              <li className="border-t border-[#d5e2f2] px-5 py-6 md:px-7 md:py-7 flex gap-4 items-start" style={{ backgroundColor: MINT_SURFACE }}>
                <span className="flex-shrink-0 w-11 h-11 rounded-xl flex items-center justify-center bg-white" style={{ color: GREEN }}>
                  <Ikon>{sparasAldrig[0].icon}</Ikon>
                </span>
                <div>
                  <p className="text-[16px] md:text-[17px] font-bold" style={{ color: NAV_BG }}>
                    Det enda som är likadant: kontrollen
                  </p>
                  <p className="mt-1 text-[15px] leading-relaxed text-slate-600">
                    En redovisningskonsult granskar all bokföring och varje deklaration innan något skickas till Skatteverket. Det har vi inte effektiviserat bort.
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          FYRA SKÄL
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Fyra skäl till det låga priset
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Inget av dem handlar om att göra mindre. Alla handlar om hur vi arbetar.
          </p>

          <ol className="mt-12 grid md:grid-cols-2 gap-5 sm:gap-6">
            {skal.map((s, i) => (
              <li key={s.titel} className="rounded-2xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
                <span
                  className="w-10 h-10 rounded-full flex items-center justify-center text-[16px] font-bold text-white"
                  style={{ backgroundColor: NAV_BG }}
                >
                  {i + 1}
                </span>
                <h3 className="mt-5 text-[20px] font-bold" style={{ color: NAV_BG }}>{s.titel}</h3>
                <p className="mt-2 text-slate-600 text-[16px] leading-relaxed">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          DET VI ALDRIG SPARAR PÅ
      ══════════════════════════════════════════ */}
      <BildSektion
        side="left"
        bg={SKY_SURFACE}
        src="/bilder/bransch-elektriker-gul-hd.jpg"
        alt="Elektriker i varseljacka som skruvar i ett nybygge"
        position="30% 8%"
      >
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Det vi aldrig sparar på
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          Det vi har effektiviserat är arbetssättet, inte kontrollen av din bokföring. Ett fel i deklarationen kan bli dyrt för dig, så där tar vi inga genvägar.
        </p>
        <ul className="mt-9 space-y-7">
          {sparasAldrig.map((s) => (
            <li key={s.titel} className="flex gap-4">
              <span className="flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center bg-white" style={{ color: NAV_BG }}>
                <Ikon>{s.icon}</Ikon>
              </span>
              <div>
                <h3 className="text-[17px] font-bold" style={{ color: NAV_BG }}>{s.titel}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{s.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </BildSektion>

      {/* ══════════════════════════════════════════
          DET HÄR INGÅR INTE
          Ärligt om vad priset kräver att vi säger nej till.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-10 lg:gap-20 items-start">
          <div>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Det här säger vi nej till
            </h2>
            <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed max-w-md">
              Ett lågt pris kräver att vi är tydliga med vad vi inte gör. Det är medvetna val, inte finstilt. Passar du inte hos oss säger vi det hellre från början.
            </p>
            <p className="mt-6 text-[15px] text-slate-600">
              Osäker på om du passar?{' '}
              <Link href="/#kontakta-oss" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                Ställ en fråga
              </Link>
              , så får du svaret på mejlen direkt.
            </p>
          </div>
          <ul className="rounded-2xl p-7 sm:p-9 space-y-4" style={{ backgroundColor: SKY_SURFACE }}>
            {ingarInte.map((p) => (
              <li key={p} className="flex gap-3">
                <Kryss />
                <span className="text-[16px] leading-relaxed text-slate-600">{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          CTA
          Mörkblått kort på ljusblå yta, så att det varken flyter ihop med den
          vita sektionen ovanför eller den mörkblå sidfoten.
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl px-6 py-11 sm:px-12 sm:py-14 lg:px-16 lg:flex lg:items-center lg:justify-between lg:gap-12" style={{ backgroundColor: NAV_BG }}>
            <div>
              <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
              <h2 className="text-[28px] sm:text-4xl font-bold leading-tight tracking-[-0.01em] text-white max-w-[30rem]">
                {MANAD} kr i månaden. Allt ingår.
              </h2>
              <p className="mt-4 text-[17px] leading-relaxed text-white/85 max-w-[34rem]">
                Bokföring, moms, förenklat årsbokslut, NE-bilaga och deklaration – granskat och inlämnat.{' '}
                <Link href="/priser" className="font-semibold text-white underline underline-offset-4">
                  Se allt som ingår
                </Link>
              </p>
              <p className="mt-3 text-[14px] text-white/55">
                {endastAr
                  ? `Exkl. moms · ${AR_TEXT} kr för hela året · Faktura efter att bokslut och firmans deklaration är inlämnade`
                  : 'Exkl. moms · Månadsvis eller årsvis · Ingen bindningstid'}
              </p>
            </div>
            <div className="flex flex-row gap-3 mt-8 lg:mt-0 lg:flex-shrink-0">
              <Link href="/?start=bli-kund&k=prisforklaring" className={PRIMAR} style={{ backgroundColor: ACCENT, color: NAV_BG }}>
                Kom igång
              </Link>
              <Link href="/#kontakta-oss" className={SEKUNDAR}>
                Ställ en fråga
              </Link>
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}
