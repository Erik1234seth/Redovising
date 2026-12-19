import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { BRAND } from '@/components/Logo';
import { BildSektion, Svang } from '@/components/BildSektion';
import { KopieraAdress } from './KopieraAdress';

// Sitelänk i Google Ads och länkad från /sa-fungerar-det. Svarar på "Vad
// behöver jag skicka in, och hur gör jag?". Samma uttryck som /sa-fungerar-det
// och /priser: mörkblå hero med foto och svängd kant, sedan vita och ljusblå
// sektioner om vartannat. Inga etiketter ovanför rubrikerna.
//
// Texterna bygger bara på det som gäller i dag: kunden mejlar underlagen till
// erik@enklabokslut.se eller laddar upp dem under Underlag i kundappen
// (src/app/app/page.tsx, src/app/app/underlag/page.tsx), FAQ:n på startsidan
// och guiderna för bank, Zettle och Shopify. Den gamla sidan beskrev ett
// kalkylark som kunden fyllde i; det arbetssättet finns inte längre.

const TITEL = 'Så skickar du in dina underlag | Enkla Bokslut';
const BESKRIVNING =
  'Mejla kvitton, fakturor och kontoutdrag till oss eller ladda upp dem i appen. Ett foto med mobilen eller en PDF räcker. Koppla bank, Zettle eller Shopify så kommer transaktionerna in av sig själva.';
const URL = 'https://enklabokslut.se/sa-skickar-du-in';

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
const SKY_SURFACE = BRAND.skySurface;

const MEJL = 'erik@enklabokslut.se';
const APP_UNDERLAG = 'https://app.enklabokslut.se/underlag';

const underlag = [
  {
    title: 'Kvitton',
    body: 'För det du köper till firman, i butik eller på nätet.',
    icon: <><path d="M6 3h12v18l-2.5-1.5L13 21l-2.5-1.5L8 21l-2-1.2z" /><path d="M9 8h6M9 11.5h6M9 15h3" /></>,
  },
  {
    title: 'Fakturor du fått',
    body: 'Från leverantörer och andra som du betalar.',
    icon: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M12.5 10.5v6M10 14l2.5 2.5L15 14" /></>,
  },
  {
    title: 'Fakturor du skickat',
    body: 'Till dina kunder, för det du sålt.',
    icon: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M12.5 16.5v-6M10 13l2.5-2.5L15 13" /></>,
  },
  {
    title: 'Kontoutdrag',
    body: 'Från firmans bankkonto. Kopplar du banken behövs de inte.',
    icon: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3 10h18M7 14.5h4" /></>,
  },
];

// Samma beskrivningar som på /sa-fungerar-det, hämtade ur guiderna.
const kopplingar = [
  {
    title: 'Bank',
    body: 'Kontots transaktioner med datum, belopp och motpart, så att du slipper ta ut kontoutdrag.',
    href: '/bankkoppling',
    lank: 'Så kopplar du banken',
    icon: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3 10h18M7 14.5h4" /></>,
  },
  {
    title: 'Zettle',
    body: 'Försäljning per momssats, betalsätt, Zettles avgifter och utbetalningar till ditt bankkonto.',
    href: '/kassasystem/zettle',
    lank: 'Så kopplar du Zettle',
    icon: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h8M8 11h2M14 11h2M8 15h2M14 15h2" /></>,
  },
  {
    title: 'Shopify',
    body: 'Webbutikens försäljning per momssats, returer, avgifter och utbetalningar till ditt bankkonto.',
    href: '/kassasystem/shopify',
    lank: 'Så kopplar du Shopify',
    icon: <><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></>,
  },
];

const braAttVeta = [
  {
    title: 'Ett foto räcker',
    body: 'Ett foto med mobilen eller en PDF räcker. Du behöver inte skanna eller skriva av något.',
    icon: <><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></>,
  },
  {
    title: 'Skicka när det passar dig',
    body: 'Du skickar underlagen när det passar dig. Vi bokför dem löpande.',
    icon: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  },
  {
    title: 'Vi frågar om något saknas',
    body: 'Är något oklart eller saknas hör vi av oss och frågar. Vi gissar aldrig i din bokföring.',
    icon: <><path d="M4 5h16v11H9l-5 4z" /><path d="M10 9a2 2 0 1 1 2.6 1.9c-.4.1-.6.5-.6.9v.2" /><path d="M12 14h.01" /></>,
  },
  {
    title: 'Inga mallar att fylla i',
    body: 'Du behöver inget bokföringsprogram och inga listor. Rätt konton och rätt moms är vårt jobb.',
    icon: <><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16v4" /></>,
  },
];

function Ikon({ children, className = 'w-6 h-6' }: { children: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function Knappar({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-row gap-3 ${className}`}>
      <Link
        href="/?start=bli-kund&k=sa-skickar-du-in"
        className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
        style={{ backgroundColor: ACCENT, color: NAV_BG }}
      >
        Kom igång
      </Link>
      <Link
        href="/#kontakta-oss"
        className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 border-white/80 text-white text-[15px] sm:text-[16px] font-semibold whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
      >
        Ställ en fråga
      </Link>
    </div>
  );
}

export default function SaSkickarDuInPage() {
  return (
    <div className="bg-white">

      {/* ══════════════════════════════════════════
          HERO
          Som /sa-fungerar-det: mörkblå yta till vänster, foto till höger med
          svängd kant. På mobil ligger fotot under texten.
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden flex flex-col lg:block lg:h-[480px] xl:h-[520px]" style={{ backgroundColor: NAV_BG }}>
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-10 sm:pt-14 sm:pb-12 lg:pt-[72px] xl:pt-20 lg:pb-0">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[34rem]">
            Så skickar du in dina underlag
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[30rem] xl:max-w-[34rem]">
            Mejla dem till oss eller ladda upp dem i appen. Ett foto med mobilen eller en PDF räcker. Resten sköter vi.
          </p>
          <Knappar className="mt-8 lg:mt-9" />
        </div>

        <div className="relative h-[280px] sm:h-[380px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[52%]">
          <Image
            src="/bilder/sa-fungerar-papper-hd.jpg"
            alt="Företagare som går igenom papper och kvitton vid skrivbordet"
            fill
            priority
            sizes="(min-width: 1024px) 52vw, 100vw"
            quality={90}
            className="object-cover object-[74%_30%] lg:object-[78%_28%]"
          />
          <Svang color={NAV_BG} className="hidden lg:block w-[30%]" />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          TVÅ SÄTT ATT SKICKA IN
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Två sätt att skicka in
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Välj det som är enklast för dig. Allt hamnar på samma ställe hos oss.
          </p>

          <div className="mt-10 grid md:grid-cols-2 gap-6">
            {/* Mejla */}
            <div className="rounded-2xl p-7 sm:p-9 border border-slate-200 flex flex-col">
              <span className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}>
                <Ikon><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5l8.5 6 8.5-6" /></Ikon>
              </span>
              <h3 className="mt-5 font-bold text-[21px]" style={{ color: NAV_BG }}>Mejla till oss</h3>
              <p className="mt-2 text-slate-600 text-[16px] leading-relaxed">
                Fota kvittot eller spara fakturan som PDF och skicka den som bilaga till:
              </p>
              <a
                href={`mailto:${MEJL}`}
                className="mt-4 inline-block self-start text-[20px] sm:text-[22px] font-bold underline underline-offset-[6px] decoration-2 break-all"
                style={{ color: BLUE }}
              >
                {MEJL}
              </a>
              <div className="mt-5 md:mt-auto md:pt-6">
                <KopieraAdress adress={MEJL} color={NAV_BG} />
              </div>
            </div>

            {/* Ladda upp */}
            <div className="rounded-2xl p-7 sm:p-9 flex flex-col" style={{ backgroundColor: SKY_SURFACE }}>
              <span className="w-12 h-12 rounded-xl flex items-center justify-center bg-white" style={{ color: NAV_BG }}>
                <Ikon><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" /><path d="M4 14v4.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V14" /></Ikon>
              </span>
              <h3 className="mt-5 font-bold text-[21px]" style={{ color: NAV_BG }}>Ladda upp i appen</h3>
              <p className="mt-2 text-slate-600 text-[16px] leading-relaxed">
                Logga in på app.enklabokslut.se och gå till Underlag. Dra och släpp filerna där, eller välj dem med knappen.
              </p>
              <p className="mt-3 text-slate-600 text-[16px] leading-relaxed">
                Under Underlag ser du också allt du skickat in, även det du mejlat, och vad som är bokfört.
              </p>
              <div className="mt-6 md:mt-auto md:pt-6">
                <a
                  href={APP_UNDERLAG}
                  className="inline-flex items-center justify-center h-11 px-6 rounded-lg text-[15px] font-bold text-white transition-opacity duration-200 hover:opacity-90"
                  style={{ backgroundColor: NAV_BG }}
                >
                  Öppna Underlag i appen
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          DET HÄR SKICKAR DU IN
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Det här skickar du in
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Underlagen för det som går in och ut ur firman. Mer än så behöver du inte göra.
          </p>

          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {underlag.map((u) => (
              <li key={u.title} className="rounded-2xl bg-white p-6 shadow-[0_8px_30px_rgba(10,35,61,0.06)]">
                <span className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}>
                  <Ikon>{u.icon}</Ikon>
                </span>
                <h3 className="mt-4 font-bold text-[17px] leading-snug" style={{ color: NAV_BG }}>{u.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{u.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          KOPPLINGAR
      ══════════════════════════════════════════ */}
      <BildSektion
        side="left"
        bg="#ffffff"
        src="/bilder/bransch-florist-gron-hd.jpg"
        alt="Florist som binder en bukett i sin butik"
        position="35% 28%"
      >
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Eller låt det komma in av sig självt
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          Koppla ditt bankkonto, eller ditt kassasystem från Zettle eller Shopify. Du kopplar en gång i appen. Sedan hämtas nya transaktioner automatiskt varje morgon.
        </p>
        <ul className="mt-9 space-y-7">
          {kopplingar.map((k) => (
            <li key={k.title} className="flex gap-4">
              <span className="flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}>
                <Ikon>{k.icon}</Ikon>
              </span>
              <div>
                <h3 className="text-[17px] font-bold" style={{ color: NAV_BG }}>{k.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{k.body}</p>
                <Link href={k.href} className="mt-2 inline-block text-[15px] font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                  {k.lank}
                </Link>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-9 text-[15px] text-slate-600 leading-relaxed">
          Vi får bara läsa. Vi kan aldrig flytta pengar eller ändra något i din kassa eller hos din bank. Kvitton och fakturor skickar du som vanligt.
        </p>
      </BildSektion>

      {/* ══════════════════════════════════════════
          BRA ATT VETA
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Bra att veta
          </h2>
          <ul className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-9">
            {braAttVeta.map((t) => (
              <li key={t.title}>
                <span className="w-12 h-12 rounded-xl flex items-center justify-center bg-white" style={{ color: NAV_BG }}>
                  <Ikon>{t.icon}</Ikon>
                </span>
                <h3 className="mt-4 text-[17px] font-bold" style={{ color: NAV_BG }}>{t.title}</h3>
                <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{t.body}</p>
              </li>
            ))}
          </ul>
          <p className="mt-12 text-[15px] text-slate-600">
            Vill du se hela vägen från kvitto till deklaration?{' '}
            <Link href="/sa-fungerar-det" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
              Så fungerar det
            </Link>
          </p>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          CTA
          Mörkblått kort på vit yta, så att det inte flyter ihop med den
          mörkblå sidfoten.
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl px-6 py-11 sm:px-12 sm:py-14 lg:px-16 lg:flex lg:items-center lg:justify-between lg:gap-12" style={{ backgroundColor: NAV_BG }}>
            <div>
              <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
              <h2 className="text-[28px] sm:text-4xl font-bold leading-tight tracking-[-0.01em] text-white max-w-[30rem]">
                Du skickar underlagen. Vi sköter resten.
              </h2>
              <p className="mt-4 text-[17px] leading-relaxed text-white/85 max-w-[34rem]">
                Börja med några frågor om din firma, eller ställ en fråga först så får du svaret på mejlen. Ingen bindningstid.
              </p>
            </div>
            <Knappar className="mt-8 lg:mt-0 lg:flex-shrink-0" />
          </div>
        </div>
      </section>

    </div>
  );
}
