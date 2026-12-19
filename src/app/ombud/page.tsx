import type { Metadata } from 'next';
import VideoPlayer from '@/components/VideoPlayer';
import { BRAND } from '@/components/Logo';
import KopieraNummer from './KopieraNummer';

// Guiden som välkomstmejlet och portalens Kom igång-lista länkar till. Stegen
// följer videon, alltså Skatteverkets e-tjänst Ombud och behörigheter. Sidan
// innehåller ett personnummer och ska därför inte hamna i Google.
export const metadata: Metadata = {
  title: 'Registrera ditt deklarationsombud | Enkla Bokslut',
  description: 'Så lägger du till ditt deklarationsombud hos Skatteverket, steg för steg.',
  robots: { index: false, follow: true },
};

const OMBUD_NAMN = 'Daniel Seth';
const OMBUD_PNR = '720607-2436';

const STEG: { titel: string; text: React.ReactNode }[] = [
  { titel: 'Gå till skatteverket.se', text: <>Sök på ”ombud” och öppna sidan Ombud för en privatperson. Den gäller också för enskild firma.</> },
  { titel: 'Öppna Ombud och behörigheter', text: 'Det är Skatteverkets e-tjänst. Logga in med ditt BankID.' },
  { titel: 'Välj Utse person som ombud', text: <>Markera ”Mig själv (gäller även enskild firma)” och tryck på Nästa.</> },
  { titel: 'Fyll i ombudet', text: <>Skriv personnumret <span className="font-semibold whitespace-nowrap">{OMBUD_PNR}</span> och välj behörigheten Deklarationsombud. Låt Tills vidare vara markerat.</> },
  { titel: 'Tryck på Lägg till och sedan Nästa', text: `Kontrollera att det står ${OMBUD_NAMN} i listan.` },
  { titel: 'Skriv under med BankID', text: 'När du får en kvittens är det klart.' },
];

export default function OmbudPage() {
  return (
    <div className="bg-white">
      <section style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-11 pb-12 sm:pt-14 sm:pb-16">
          <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: BRAND.accent }} />
          <h1 className="text-[32px] sm:text-[44px] font-bold leading-[1.1] tracking-[-0.02em] text-white">
            Registrera ditt deklarationsombud
          </h1>
          <p className="mt-4 text-[17px] leading-relaxed text-white/85">
            Då kan vi lämna in momsen och deklarationen åt dig. Det tar ett par minuter med BankID.
          </p>
        </div>
      </section>

      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="rounded-2xl p-5 sm:p-6" style={{ backgroundColor: BRAND.skySurface }}>
          <p className="text-sm font-semibold text-slate-600">Ditt deklarationsombud</p>
          <p className="mt-1 text-[17px] font-bold" style={{ color: BRAND.navy }}>{OMBUD_NAMN}</p>
          <div className="flex items-center justify-between gap-3 mt-1">
            <span className="text-2xl font-extrabold tabular-nums whitespace-nowrap" style={{ color: BRAND.navy }}>{OMBUD_PNR}</span>
            <KopieraNummer nummer={OMBUD_PNR} />
          </div>
        </div>

        <h2 className="mt-10 text-2xl font-extrabold" style={{ color: BRAND.navy }}>Så här gör du</h2>
        <ol className="mt-6 space-y-6">
          {STEG.map((s, i) => (
            <li key={s.titel} className="flex gap-4">
              <span className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-bold text-white" style={{ backgroundColor: BRAND.navy }}>
                {i + 1}
              </span>
              <div className="pt-1">
                <h3 className="text-[17px] font-bold leading-snug" style={{ color: BRAND.navy }}>{s.titel}</h3>
                <p className="mt-1 text-slate-600 text-[15px] leading-relaxed">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <h2 className="mt-12 mb-5 text-2xl font-extrabold" style={{ color: BRAND.navy }}>Se hur det går till</h2>
        <VideoPlayer videoUrl="/videos/ombudny.mp4" title="Registrera ombud hos Skatteverket" />

        <p className="mt-8 text-[15px] leading-relaxed text-slate-600">
          Ombudet gäller tills vidare, och du kan ta bort det när du vill i samma e-tjänst. Kör du fast?
          Mejla <a href="mailto:erik@enklabokslut.se" className="font-semibold underline underline-offset-2" style={{ color: BRAND.blue }}>erik@enklabokslut.se</a>.
        </p>
      </div>
    </div>
  );
}
