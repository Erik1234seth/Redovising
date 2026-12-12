import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { BRAND } from '@/components/Logo';

export const metadata: Metadata = {
  title: 'Om oss | Enkla Bokslut',
  description: 'Enkla Bokslut sköter bokföring, moms och deklaration för enskilda firmor utan anställda – till ett lågt, fast pris.',
  alternates: { canonical: 'https://enklabokslut.se/om-oss' },
};
import { BildSektion, Svang } from '@/components/BildSektion';

// Samma uttryck som startsidan: mörkblå hero med foto och svängd kant, sedan
// vita och ljusblå sektioner om vartannat. Inga etiketter ovanför rubrikerna.
const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;

const specialisering = [
  {
    title: 'Bara enskilda firmor',
    body: 'Vi kan reglerna för enskild firma och förenklat årsbokslut på djupet, i stället för lite om alla bolagsformer.',
    icon: <><path d="M3 21h18M5 21V8l7-5 7 5v13" /><path d="M10 21v-6h4v6" /></>,
  },
  {
    title: 'Inga anställda',
    body: 'Utan löner och personaladministration blir varje firma enkel att överblicka och lätt att kontrollera.',
    icon: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7" /></>,
  },
  {
    title: 'Samma flöde varje år',
    body: 'Underlag in, bokföring, moms och bokslut. När arbetet följer samma mönster kan vi göra det effektivt och noggrant.',
    icon: <><path d="M20 12a8 8 0 0 1-14.3 4.9" /><path d="M4 12a8 8 0 0 1 14.3-4.9" /><path d="M18.5 3v4.2h-4.2M5.5 21v-4.2h4.2" /></>,
  },
];

const steg = [
  { title: 'Du mejlar in underlagen', body: 'Kvitton, fakturor och kontoutdrag skickar du när det passar dig. Ett foto med mobilen räcker.' },
  { title: 'Vi bokför och kontrollerar', body: 'Vi går igenom underlagen och bokför dem löpande. En redovisningskonsult granskar att allt stämmer.' },
  { title: 'Vi frågar om något är oklart', body: 'Är något otydligt hör vi av oss. Vi gissar aldrig i din bokföring.' },
  { title: 'Vi lämnar in i tid', body: 'Moms, årsbokslut, NE-bilaga och deklaration skickar vi till Skatteverket före varje deadline.' },
];

const prisPunkter = [
  'En tydligt avgränsad målgrupp: enskilda firmor utan anställda',
  'Samma arbetssätt för alla kunder i stället för timdebiterad rådgivning',
  'Moment som går att automatisera görs inte för hand',
  'En redovisningskonsult granskar ändå allt innan det skickas in',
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

function Ikon({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export default function OmOssPage() {
  return (
    <div className="bg-white">

      {/* ══════════════════════════════════════════
          HERO
          Som startsidans hero: mörkblå yta till vänster, foto till höger med
          svängd kant. Fotot är speglat så att personen sitter till höger.
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden flex flex-col lg:block lg:h-[480px] xl:h-[520px]" style={{ backgroundColor: NAV_BG }}>
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-10 sm:pt-14 sm:pb-12 lg:pt-[72px] xl:pt-20 lg:pb-0">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[36rem]">
            Vi gör en sak och gör den ordentligt.
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[30rem] xl:max-w-[34rem]">
            Enkla Bokslut sköter bokföring, moms och deklaration för enskilda firmor utan anställda. Inget annat, så att det blir rätt och till ett lågt, fast pris.
          </p>
          <div className="flex flex-row gap-3 mt-8 lg:mt-9">
            <Link
              href="/kvalificera"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
              style={{ backgroundColor: ACCENT, color: NAV_BG }}
            >
              Kom igång
            </Link>
            <Link
              href="/#packages"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-7 rounded-lg border-2 border-white/80 text-white text-[16px] font-semibold transition-colors duration-200 hover:bg-white/10"
            >
              Se pris
            </Link>
          </div>
        </div>

        <div className="relative h-[280px] sm:h-[380px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[52%]">
          <Image
            src="/bilder/om-oss-dator-hd.jpg"
            alt="Företagare som funderar vid datorn"
            fill
            priority
            sizes="(min-width: 1024px) 1672px, (min-width: 640px) 100vw, 140vw"
            quality={90}
            className="object-cover object-[70%_30%] lg:object-[80%_30%]"
          />
          <Svang color={NAV_BG} className="hidden lg:block w-[30%]" />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          VARFÖR VI FINNS
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 lg:gap-20 items-center">
          <div>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Bokföring ska kännas enkel
            </h2>
            <div className="mt-6 space-y-4 text-slate-600 text-base sm:text-lg leading-relaxed max-w-[62ch]">
              <p>
                Många som driver enskild firma tycker att bokföring, moms och deklaration är krångligt, dyrt och osäkert. Man vet inte alltid om man har gjort rätt, och en vanlig redovisningsbyrå kan kännas för dyr för en liten verksamhet.
              </p>
              <p>
                Samtidigt måste det bli rätt. Fel i bokföringen eller deklarationen kan bli dyrt och ge problem med Skatteverket längre fram.
              </p>
              <p>
                Därför finns Enkla Bokslut: redovisning som är begriplig och prisvärd för enskilda firmor, utan att vi slarvar med noggrannheten.
              </p>
            </div>
          </div>

          <div className="rounded-2xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
            <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Det här vill vi ändra på</h3>
            <ul className="mt-6 divide-y divide-[#d5e2f2]">
              {[
                { from: 'Krångligt', to: 'Du mejlar in underlagen, vi gör resten' },
                { from: 'Dyrt', to: 'Fast pris utan timarvoden' },
                { from: 'Osäkert', to: 'En redovisningskonsult granskar allt' },
              ].map((item) => (
                <li key={item.from} className="py-4 first:pt-0 last:pb-0">
                  <p className="text-[14px] font-semibold text-slate-400 line-through">{item.from}</p>
                  <p className="mt-1 text-[16px] font-semibold" style={{ color: NAV_BG }}>{item.to}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SPECIALISERING
      ══════════════════════════════════════════ */}
      <BildSektion
        side="left"
        bg={SKY_SURFACE}
        src="/bilder/om-oss-cafe-hd.jpg"
        alt="Caféägare som skär bröd bakom disken"
        position="22% 30%"
      >
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Vi försöker inte passa alla
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          Att vi bara hjälper enskilda firmor utan anställda är ett medvetet val. Det är därför vi kan hålla priset nere och ändå vara noggranna.
        </p>
        <ul className="mt-9 space-y-7">
          {specialisering.map((item) => (
            <li key={item.title} className="flex gap-4">
              <span className="flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center bg-white" style={{ color: NAV_BG }}>
                <Ikon>{item.icon}</Ikon>
              </span>
              <div>
                <h3 className="text-[17px] font-bold" style={{ color: NAV_BG }}>{item.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </BildSektion>

      {/* ══════════════════════════════════════════
          SÅ ARBETAR VI
          Fyra steg i rad på dator, med en linje mellan siffrorna.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Så arbetar vi
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Samma tydliga steg för alla kunder, året runt.
          </p>
          <ol className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10">
            {steg.map((s, i) => (
              <li key={s.title} className="relative">
                {i < steg.length - 1 && (
                  <span className="hidden lg:block absolute top-[18px] left-12 right-0 h-px bg-slate-200" aria-hidden="true" />
                )}
                <span
                  className="relative w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-bold text-white"
                  style={{ backgroundColor: NAV_BG }}
                >
                  {i + 1}
                </span>
                <h3 className="mt-5 font-bold text-[17px]" style={{ color: NAV_BG }}>{s.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          PRISET
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <div>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Hur kan priset vara så lågt?
            </h2>
            <div className="mt-6 space-y-4 text-slate-600 text-base sm:text-lg leading-relaxed max-w-[60ch]">
              <p>Ett lågt pris betyder inte sämre kvalitet. Det handlar om hur vi arbetar.</p>
              <p>
                Eftersom alla våra kunder följer samma regler kan vi standardisera arbetet. Det vi har effektiviserat är arbetssättet, inte kontrollen av din bokföring.
              </p>
            </div>
          </div>

          <ul className="rounded-2xl bg-white p-7 sm:p-9 space-y-4 shadow-[0_8px_30px_rgba(10,35,61,0.06)]">
            {prisPunkter.map((p) => (
              <li key={p} className="flex gap-3">
                <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5" fill="none" stroke={GREEN} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          PASSAR / PASSAR INTE
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Passar Enkla Bokslut dig?
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Vi säger hellre det rakt från början än lovar mer än vi kan hålla.
          </p>

          <div className="mt-10 grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Vi passar dig om</h3>
              <ul className="mt-6 space-y-3.5">
                {passar.map((p) => (
                  <li key={p} className="flex gap-3">
                    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5" fill="none" stroke={GREEN} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/kvalificera"
                className="mt-8 inline-flex items-center justify-center h-12 px-7 rounded-lg font-bold text-white transition-colors duration-200 hover:bg-[#123250]"
                style={{ backgroundColor: NAV_BG }}
              >
                Kom igång
              </Link>
            </div>

            <div className="rounded-2xl p-7 sm:p-9 border border-slate-200">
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
                  Fråga oss
                </Link>
              </p>
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}
