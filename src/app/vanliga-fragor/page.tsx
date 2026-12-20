import type { Metadata } from 'next';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';
import { baraArsbetalning, ARSBETALNING_AR } from '@/lib/arsbetalning';
import { FaqDragspel, Kategorilankar, type FaqKategori } from './FaqDelar';

// Samma uttryck som om-oss: mörkblå hero med accentstreck, sedan vita och
// ljusblå ytor. Heron är lägre och utan foto, eftersom det här är en
// uppslagssida där besökaren vill komma till sin fråga fort.
const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const SKY_SURFACE = BRAND.skySurface;

// Priset och årsbetalningen beror på datumet (se src/lib/arsbetalning.ts).
// Sidan byggs om en gång per dygn så att texten byter av sig själv.
export const revalidate = 86400;

export const metadata: Metadata = {
  title: 'Vanliga frågor | Enkla Bokslut',
  description:
    'Svar på vanliga frågor om Enkla Bokslut: vem tjänsten passar, vad den kostar, hur du skickar in underlag och hur avtalet fungerar. Bokföring, moms och deklaration för enskilda firmor.',
  alternates: { canonical: 'https://enklabokslut.se/vanliga-fragor' },
  openGraph: {
    title: 'Vanliga frågor | Enkla Bokslut',
    description: 'Om tjänsten och priset. Raka svar för dig som driver enskild firma utan anställda.',
    url: 'https://enklabokslut.se/vanliga-fragor',
    type: 'website',
  },
};

// Frågorna från startsidans FAQ (src/app/page.tsx, landingFaqItems) är
// kopierade hit och grupperade. De övriga bygger bara på det som står i koden
// eller på sajten: om-oss (passar/passar inte), packages.ts, arsbetalning.ts,
// deadlines.ts, guiderna för bank och kassasystem och de allmänna villkoren.
function kategorier(): FaqKategori[] {
  const endastAr = baraArsbetalning();

  return [
    {
      id: 'tjansten',
      titel: 'Tjänsten',
      fragor: [
        {
          q: 'Vem passar Enkla Bokslut för?',
          a: 'Enkla Bokslut är till för dig som driver enskild firma utan anställda och omsätter upp till 3 miljoner kronor om året.\n\nVi kan tyvärr inte hjälpa företag med anställda eller verksamheter med särskilt komplexa skatte- och momsregler, till exempel skogs- och lantbruk eller taxi.',
        },
        {
          q: 'Passar det mig som har aktiebolag?',
          a: 'Nej. Vi hjälper bara enskilda firmor. Driver du aktiebolag eller handelsbolag, eller har du anställda och behöver lönehantering, är en annan byrå ett bättre val.\n\nAtt vi bara gör en sak är ett medvetet val. Det är därför vi kan hålla priset nere och ändå vara noggranna.',
          lankar: [{ href: '/om-oss', text: 'Läs mer om vilka vi passar' }],
        },
        {
          q: 'Behöver jag kunna bokföring?',
          a: 'Nej. Du skickar in dina kvitton och fakturor, så bokför vi dem åt dig. Rätt konton och rätt moms är vårt jobb, och är något oklart frågar vi dig.',
        },
        {
          q: 'Följer ni reglerna?',
          a: 'Ja. Vi följer reglerna för förenklat årsbokslut (K1), som gäller enskilda firmor med en omsättning på högst 3 miljoner kronor. Alla våra kunder omfattas av just de reglerna, så det är dem vi kan bäst.',
        },
        {
          q: 'Ingår rådgivning?',
          a: 'Vi sköter bokföring, moms, årsbokslut, NE-bilaga och deklaration, och vi hör av oss när något i underlagen är oklart. Löpande rådgivning utöver det ingår inte. Vill du ha det passar en annan byrå bättre.',
        },
        {
          q: 'Vad händer vid årets slut?',
          a: 'Vi hör av oss och ber om de sista uppgifterna som behövs för bokslutet. Sedan gör vi årsbokslutet, NE-bilagan och din deklaration och lämnar in allt till Skatteverket.',
        },
        {
          q: 'När ska deklarationen vara inne?',
          a: 'NE-bilagan och deklarationen ska vara inne hos Skatteverket senast den 2 maj året efter räkenskapsåret. Infaller dagen på en helg flyttas den till nästa vardag.\n\nSom kund behöver du inte hålla koll på datumet själv. Vi lämnar in åt dig före deadline.',
        },
      ],
    },
    {
      id: 'priset',
      titel: 'Priset och betalning',
      fragor: [
        {
          q: 'Vad kostar det?',
          a: endastAr
            ? '399 kr i månaden exklusive moms. För 2026 finns bara årsbetalning, så du betalar för årets alla tolv månader på en gång: 4 788 kr för hela året. Allt ingår: löpande bokföring, moms, årsbokslut, NE-bilaga och deklaration.\n\nDu betalar inget i förskott. Fakturan kommer först efter att bokslut och firmans deklaration är inlämnade.'
            : '399 kr i månaden exklusive moms, eller 4 788 kr för hela året. Allt ingår: löpande bokföring, moms, årsbokslut, NE-bilaga och deklaration.\n\nBetalar du årsvis faktureras du först efter att bokslut och firmans deklaration är inlämnade.',
        },
        ...(endastAr
          ? [{
              q: 'Varför går det bara att betala årsvis?',
              a: `Bokslutet och deklarationen gäller hela kalenderåret, så det är hela året vi tar betalt för. Därför finns bara årsbetalning för ${ARSBETALNING_AR}.\n\nPriset är detsamma: 399 kr i månaden exklusive moms, betalt som 4 788 kr för hela året.`,
            }]
          : []),
        {
          q: 'Hur kan det vara så billigt?',
          a: 'Vi gör bara en sak: bokföring och bokslut för enskilda firmor som följer de förenklade reglerna. Därför kan vi standardisera arbetet och automatisera moment som annars görs för hand.\n\nAll bokföring och varje deklaration granskas ändå av en redovisningskonsult innan något skickas till Skatteverket.',
        },
      ],
    },
    {
      id: 'underlag',
      titel: 'Underlag och kopplingar',
      fragor: [
        {
          q: 'Hur skickar jag in mina underlag?',
          a: 'Du mejlar dem till erik@enklabokslut.se eller laddar upp dem i appen, när det passar dig. Ett foto med mobilen eller en PDF räcker.\n\nHar du kassasystem från Zettle eller Shopify kan du koppla det till oss, så kommer försäljningen in av sig själv.',
        },
        {
          q: 'Behöver jag ett bokföringsprogram?',
          a: 'Nej. Du behöver inte köpa eller lära dig något bokföringsprogram. Du mejlar in underlagen, så sköter vi bokföringen.',
        },
        {
          q: 'Kan jag koppla min bank?',
          a: 'Ja. I appen kopplar du ditt bankkonto under Bank & kopplingar. Då hämtas kontots transaktioner automatiskt varje morgon och du slipper ta ut kontoutdrag.\n\nVi får bara läsa. Vi kan aldrig flytta pengar, göra betalningar eller ändra något hos din bank.',
          lankar: [{ href: '/bankkoppling', text: 'Så kopplar du din bank' }],
        },
        {
          q: 'Hur fungerar kopplingen till Zettle och Shopify?',
          a: 'Du kopplar kassan eller webbutiken under Bank & kopplingar i appen. Vi hämtar försäljningen sedan årets början, och efter det kommer nya köp in automatiskt varje morgon. Varje dag med försäljning bokförs som en dagskassa.\n\nVi får bara läsa. Vi kan inte ändra något i kassan eller butiken och kan inte flytta pengar.',
          lankar: [
            { href: '/kassasystem/zettle', text: 'Så kopplar du Zettle' },
            { href: '/kassasystem/shopify', text: 'Så kopplar du Shopify' },
          ],
        },
      ],
    },
    {
      id: 'avtal',
      titel: 'Avtal',
      fragor: [
        {
          q: 'Kan jag avsluta när jag vill?',
          a: 'Ja. Det finns ingen bindningstid, så du kan avsluta när du vill.',
        },
        {
          q: 'Hur säger jag upp tjänsten?',
          a: 'Du säger upp via ditt konto eller via e-post. Uppsägningen gäller från slutet av den period du redan har betalat för. Fram till dess har du normalt kvar tillgången till tjänsten.',
          lankar: [{ href: '/allmanna-villkor', text: 'Läs de allmänna villkoren' }],
        },
      ],
    },
  ];
}

export default function VanligaFragorPage() {
  const data = kategorier();
  const lankar = data.map(({ id, titel }) => ({ id, titel }));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: data.flatMap((k) =>
      k.fragor.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a.replace(/\n\n/g, ' ') },
      })),
    ),
  };

  return (
    <div className="bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ══════════════════════════════════════════
          HERO
      ══════════════════════════════════════════ */}
      <section style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-12 sm:pt-14 sm:pb-14 lg:pt-[72px] lg:pb-[72px]">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[36rem]">
            Vanliga frågor
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[34rem]">
            Raka svar om tjänsten, priset och hur det går till. Hittar du inte din fråga kan du alltid skriva till oss.
          </p>
          <div className="flex flex-row gap-3 mt-8 lg:mt-9">
            <Link
              href="/?start=bli-kund&k=vanliga-fragor"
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
      </section>

      {/* ══════════════════════════════════════════
          SNABBLÄNKAR PÅ MOBIL
          Följer med under menyn när man skrollar.
      ══════════════════════════════════════════ */}
      <div className="lg:hidden sticky top-16 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <Kategorilankar kategorier={lankar} variant="flikar" />
        </div>
      </div>

      {/* ══════════════════════════════════════════
          FRÅGORNA
          Som startsidans FAQ: vänsterspalten följer med på dator, med
          kategorierna och "Hittar du inte svaret?". Frågorna till höger.
      ══════════════════════════════════════════ */}
      <section className="pt-10 pb-20 sm:pt-14 sm:pb-24 lg:pt-20 lg:pb-28 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-10 lg:gap-20">
          <aside className="hidden lg:block lg:sticky lg:top-28 self-start">
            <Kategorilankar kategorier={lankar} variant="lista" />

            <div className="mt-10 rounded-2xl p-7" style={{ backgroundColor: SKY_SURFACE }}>
              <p className="font-bold text-[17px]" style={{ color: NAV_BG }}>Hittar du inte svaret?</p>
              <p className="mt-2 text-slate-600 text-[15px] leading-relaxed">
                Skriv till oss, så svarar vi oftast inom en arbetsdag.
              </p>
              <Link
                href="/#kontakta-oss"
                className="mt-5 inline-flex items-center justify-center h-11 px-6 rounded-lg font-bold text-white text-[15px] transition-colors duration-200 hover:bg-[#123250]"
                style={{ backgroundColor: NAV_BG }}
              >
                Ställ en fråga
              </Link>
            </div>
          </aside>

          <div className="space-y-14 sm:space-y-16">
            {data.map((k) => (
              <div key={k.id} id={k.id} className="scroll-mt-36 lg:scroll-mt-28">
                <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight mb-4 sm:mb-6" style={{ color: NAV_BG }}>
                  {k.titel}
                </h2>
                <FaqDragspel kategori={k} />
              </div>
            ))}

            <div className="lg:hidden rounded-2xl p-6 sm:p-7" style={{ backgroundColor: SKY_SURFACE }}>
              <p className="font-bold text-[17px]" style={{ color: NAV_BG }}>Hittar du inte svaret?</p>
              <p className="mt-2 text-slate-600 text-[15px] leading-relaxed">
                Skriv till oss, så svarar vi oftast inom en arbetsdag.
              </p>
              <Link
                href="/#kontakta-oss"
                className="mt-5 inline-flex items-center justify-center h-11 px-6 rounded-lg font-bold text-white text-[15px] transition-colors duration-200 hover:bg-[#123250]"
                style={{ backgroundColor: NAV_BG }}
              >
                Ställ en fråga
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          AVSLUTANDE CTA
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-10 lg:gap-20 items-center">
          <div>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Fick du svar på dina frågor?
            </h2>
            <p className="mt-4 max-w-[52ch] text-slate-600 text-base sm:text-lg leading-relaxed">
              Kom igång direkt, eller ställ en fråga så får du svaret på mejlen. Ingen bindningstid.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-3">
            <Link
              href="/?start=bli-kund&k=vanliga-fragor"
              className="flex items-center justify-center h-12 lg:h-[52px] px-8 rounded-lg text-[16px] font-bold text-white transition-colors duration-200 hover:bg-[#123250]"
              style={{ backgroundColor: NAV_BG }}
            >
              Kom igång
            </Link>
            <Link
              href="/#kontakta-oss"
              className="flex items-center justify-center h-12 lg:h-[52px] px-7 rounded-lg border-2 text-[16px] font-semibold bg-white transition-colors duration-200 hover:bg-white/60"
              style={{ borderColor: NAV_BG, color: NAV_BG }}
            >
              Ställ en fråga
            </Link>
          </div>
          <p className="lg:col-span-2 text-[15px] text-slate-600">
            Vill du läsa mer om hur vi arbetar?{' '}
            <Link href="/om-oss" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
              Om Enkla Bokslut
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
