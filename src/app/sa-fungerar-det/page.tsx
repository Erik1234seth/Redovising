import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { BRAND } from '@/components/Logo';
import { BildSektion, Svang } from '@/components/BildSektion';

// Sitelänk i Google Ads: "Så fungerar det – Mejla in dina underlag, vi sköter
// resten". Samma uttryck som /om-oss: mörkblå hero med foto och svängd kant,
// sedan vita och ljusblå sektioner om vartannat. Inga etiketter ovanför
// rubrikerna. Texterna bygger på stegen på startsidan och /om-oss, FAQ:n och
// guiderna för Zettle, Shopify och bankkoppling — inget annat utlovas.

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

const duGor = [
  'Mejlar in eller laddar upp kvitton, fakturor och kontoutdrag när det passar dig. Ett foto med mobilen eller en PDF räcker.',
  'Svarar när vi hör av oss om något är oklart.',
  'Kopplar gärna bank och kassasystem, så kommer de transaktionerna in av sig själva.',
];

const viGor = [
  'Bokför underlagen löpande, med rätt konton och rätt moms',
  'Gör momsdeklarationen i tid till varje deadline',
  'Gör årsbokslutet och NE-bilagan när året är slut',
  'Lämnar in deklarationen till Skatteverket',
  'Låter en redovisningskonsult granska allt innan det skickas in',
];

const steg = [
  {
    title: 'Du mejlar in underlagen',
    body: 'Kvitton, fakturor och kontoutdrag mejlar du till oss eller laddar upp i appen, när det passar dig.',
    icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5l8.5 6 8.5-6" /></>,
  },
  {
    title: 'Vi går igenom och bokför',
    body: 'Vi kontrollerar underlagen och bokför dem löpande. Rätt konton och rätt moms är vårt jobb, inte ditt.',
    icon: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M10 13.5l2 2 3.5-4" /></>,
  },
  {
    title: 'Vi frågar om något är oklart',
    body: 'Är något otydligt hör vi av oss och frågar dig. Vi gissar aldrig i din bokföring.',
    icon: <><path d="M4 5h16v11H9l-5 4z" /><path d="M10 9a2 2 0 1 1 2.6 1.9c-.4.1-.6.5-.6.9v.2" /><path d="M12 14h.01" /></>,
  },
  {
    title: 'Moms, bokslut och NE-bilaga',
    body: 'Vi gör din momsdeklaration i tid till varje deadline och, när året är slut, ditt årsbokslut och din NE-bilaga.',
    icon: <><path d="M19 5L5 19" /><circle cx="7" cy="7" r="2.5" /><circle cx="17" cy="17" r="2.5" /></>,
  },
  {
    title: 'Vi lämnar in till Skatteverket',
    body: 'En redovisningskonsult granskar allt innan det skickas. Sedan lämnar vi in deklarationen. Du behöver inte göra något mer.',
    icon: <><path d="M3 21h18M5 21V10M19 21V10M9.5 21V10M14.5 21V10" /><path d="M2.5 10L12 4l9.5 6z" /></>,
  },
];

const kopplingar = [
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
  {
    title: 'Bank',
    body: 'Kontots transaktioner med datum, belopp och motpart, så att du slipper ta ut kontoutdrag.',
    href: '/bankkoppling',
    lank: 'Så kopplar du banken',
    icon: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3 10h18M7 14.5h4" /></>,
  },
];

const aret = [
  {
    title: 'Under året',
    body: 'Du mejlar in underlag när det passar dig, och kopplad bank eller kassa hämtas varje morgon. Vi bokför löpande och gör momsdeklarationen i tid till varje deadline.',
  },
  {
    title: 'När året är slut',
    body: 'Vi hör av oss och ber om de sista uppgifterna som behövs för bokslutet. Sedan gör vi årsbokslutet, NE-bilagan och din deklaration.',
  },
  {
    title: 'Senast 2 maj',
    body: 'Deklarationen för en enskild firma ska vara inne hos Skatteverket senast den 2 maj året efter. Vi lämnar in åt dig före deadline.',
  },
];

function Ikon({ children, className = 'w-6 h-6' }: { children: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function Bock() {
  return (
    <svg viewBox="0 0 24 24" className="flex-shrink-0 w-5 h-5 mt-0.5" fill="none" stroke={GREEN} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Knappar({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-row gap-3 ${className}`}>
      <Link
        href="/kvalificera"
        className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
        style={{ backgroundColor: ACCENT, color: NAV_BG }}
      >
        Kom igång
      </Link>
      <Link
        href="/boka-mote"
        className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] px-3 sm:px-7 rounded-lg border-2 border-white/80 text-white text-[15px] sm:text-[16px] font-semibold whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
      >
        Boka gratis möte
      </Link>
    </div>
  );
}

export default function SaFungerarDetPage() {
  return (
    <div className="bg-white">

      {/* ══════════════════════════════════════════
          HERO
          Som /om-oss: mörkblå yta till vänster, foto till höger med svängd kant.
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden flex flex-col lg:block lg:h-[480px] xl:h-[520px]" style={{ backgroundColor: NAV_BG }}>
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-10 sm:pt-14 sm:pb-12 lg:pt-[72px] xl:pt-20 lg:pb-0">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[36rem]">
            Du mejlar in underlagen. Vi sköter resten.
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[30rem] xl:max-w-[34rem]">
            Så går det till, från första kvittot till inlämnad deklaration. Du behöver inte kunna bokföring och inget bokföringsprogram.
          </p>
          <Knappar className="mt-8 lg:mt-9" />
        </div>

        <div className="relative h-[280px] sm:h-[380px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[52%]">
          <Image
            src="/bilder/bransch-butik-hd.jpg"
            alt="Butiksägare i förkläde som läser på datorn i sin klädbutik"
            fill
            priority
            sizes="(min-width: 1024px) 52vw, 100vw"
            quality={90}
            className="object-cover object-[50%_22%] lg:object-[60%_20%]"
          />
          <Svang color={NAV_BG} className="hidden lg:block w-[30%]" />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          DIN DEL OCH VÅR DEL
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Vad du gör och vad vi gör
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Din del är liten. Bokföring, moms, bokslut och deklaration är vårt jobb.
          </p>

          <div className="mt-10 grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6">
            <div className="rounded-2xl p-7 sm:p-9 border border-slate-200 flex flex-col">
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Det här gör du</h3>
              <ul className="mt-6 space-y-3.5">
                {duGor.map((p) => (
                  <li key={p} className="flex gap-3">
                    <Bock />
                    <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-8 md:mt-auto md:pt-8 text-[15px] text-slate-600">
                Vill du veta mer om underlagen?{' '}
                <Link href="/sa-skickar-du-in" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                  Så skickar du in
                </Link>
              </p>
            </div>

            <div className="rounded-2xl p-7 sm:p-9" style={{ backgroundColor: SKY_SURFACE }}>
              <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>Det här gör vi</h3>
              <ul className="mt-6 space-y-3.5">
                {viGor.map((p) => (
                  <li key={p} className="flex gap-3">
                    <Bock />
                    <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          STEGEN
          Samma steg som "Så går det till" på startsidan och /om-oss.
          Mobil: lodrät tidslinje med linje mellan siffrorna. Dator: fem kort i
          rad med en vågrät linje genom siffrorna.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Från första kvittot till deklarationen
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Samma tydliga steg för alla kunder, året runt.
          </p>

          <ol className="mt-12 grid gap-5 lg:grid-cols-5 lg:gap-5">
            {steg.map((s, i) => (
              <li key={s.title} className="relative flex gap-4 lg:flex-col lg:gap-0">
                {i < steg.length - 1 && (
                  <>
                    <span className="lg:hidden absolute left-[19px] top-10 -bottom-5 w-0.5 bg-[#c9daef]" aria-hidden="true" />
                    <span className="hidden lg:block absolute top-[19px] left-10 -right-5 h-0.5 bg-[#c9daef]" aria-hidden="true" />
                  </>
                )}
                <span
                  className="relative z-10 flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-[16px] font-bold text-white"
                  style={{ backgroundColor: NAV_BG }}
                >
                  {i + 1}
                </span>
                <div className="flex-1 min-w-0 rounded-2xl bg-white p-5 sm:p-6 lg:mt-5 shadow-[0_8px_30px_rgba(10,35,61,0.06)]">
                  <span className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}>
                    <Ikon>{s.icon}</Ikon>
                  </span>
                  <h3 className="mt-4 font-bold text-[17px] leading-snug" style={{ color: NAV_BG }}>{s.title}</h3>
                  <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          KOPPLINGAR
      ══════════════════════════════════════════ */}
      <BildSektion
        side="left"
        bg="#ffffff"
        src="/bilder/bransch-cafe-hd.jpg"
        alt="Caféägare som skummar mjölk vid espressomaskinen"
        position="40% 25%"
      >
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Försäljning och bank kommer in av sig själva
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          Har du kassasystem från Zettle eller Shopify kan du koppla det till oss, och detsamma gäller ditt bankkonto. Du kopplar en gång i appen. Sedan hämtas nya transaktioner automatiskt varje morgon.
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
          Vi får bara läsa. Vi kan aldrig flytta pengar eller ändra något i din kassa eller hos din bank.
        </p>
      </BildSektion>

      {/* ══════════════════════════════════════════
          ÅRET
          Tre faser i ordning. Mobil: lodrät linje till vänster. Dator: tre
          kolumner med en vågrät linje ovanför.
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Så ser året ut
          </h2>
          <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
            Du behöver inte hålla koll på datum. Vi vet när allt ska vara inne.
          </p>

          <ol className="mt-12 grid gap-8 md:grid-cols-3 md:gap-6">
            {aret.map((fas, i) => (
              <li key={fas.title} className="relative pl-8 md:pl-0 md:pt-8">
                <span className="absolute left-0 top-1.5 bottom-0 w-0.5 md:top-0 md:bottom-auto md:right-0 md:w-auto md:h-0.5 bg-[#c9daef]" aria-hidden="true" />
                <span
                  className="absolute -left-[7px] top-1 w-4 h-4 rounded-full border-[3px] md:left-0 md:-top-[7px]"
                  style={{ borderColor: NAV_BG, backgroundColor: i === aret.length - 1 ? NAV_BG : SKY_SURFACE }}
                  aria-hidden="true"
                />
                <h3 className="font-bold text-[19px]" style={{ color: NAV_BG }}>{fas.title}</h3>
                <p className="mt-2 text-slate-600 text-[15px] sm:text-base leading-relaxed max-w-[42ch]">{fas.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          CTA
          Mörkblått kort på vit yta, så att det varken flyter ihop med den
          ljusblå sektionen ovanför eller den mörkblå sidfoten.
      ══════════════════════════════════════════ */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl px-6 py-11 sm:px-12 sm:py-14 lg:px-16 lg:flex lg:items-center lg:justify-between lg:gap-12" style={{ backgroundColor: NAV_BG }}>
            <div>
              <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
              <h2 className="text-[28px] sm:text-4xl font-bold leading-tight tracking-[-0.01em] text-white max-w-[30rem]">
                Lämna över bokföringen till oss
              </h2>
              <p className="mt-4 text-[17px] leading-relaxed text-white/85 max-w-[34rem]">
                Börja med några frågor om din firma, eller boka ett gratis möte om du vill prata med oss först. Ingen bindningstid.
              </p>
            </div>
            <Knappar className="mt-8 lg:mt-0 lg:flex-shrink-0" />
          </div>
        </div>
      </section>

    </div>
  );
}
