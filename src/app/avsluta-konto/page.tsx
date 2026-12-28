import type { Metadata } from 'next';
import { BRAND } from '@/components/Logo';

// Google Play kräver en öppen sida där kunden kan be om att få sitt konto
// borttaget utan att ha appen. Tiden (30 dagar) och vad som sparas är samma som
// i appen och i /api/konto/avsluta. Ändra på alla ställen samtidigt.

const TITEL = 'Avsluta konto | Enkla Bokslut';
const BESKRIVNING = 'Så avslutar du ditt konto hos Enkla Bokslut och får dina uppgifter borttagna.';
const MEJL = 'erik@enklabokslut.se';

export const metadata: Metadata = {
  title: TITEL,
  description: BESKRIVNING,
  alternates: { canonical: 'https://enklabokslut.se/avsluta-konto' },
};

function Del({ rubrik, children }: { rubrik: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-xl sm:text-2xl font-extrabold mb-4" style={{ color: BRAND.navy }}>{rubrik}</h2>
      <div className="space-y-4 text-base leading-relaxed text-slate-600">{children}</div>
    </section>
  );
}

export default function AvslutaKontoPage() {
  const mejlto = `mailto:${MEJL}?subject=${encodeURIComponent('Avsluta mitt konto')}&body=${encodeURIComponent('Hej!\n\nJag vill avsluta mitt konto hos Enkla Bokslut.\n\nMitt namn:\nMejladressen jag loggar in med:\n')}`;
  return (
    <div className="bg-white">
      <section className="px-6 py-16 sm:py-20" style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-3xl mx-auto">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-3">Avsluta ditt konto</h1>
          <p className="text-white/80 text-lg leading-relaxed">
            Här ser du hur du avslutar ditt konto i appen och på webben hos Enkla Bokslut.
          </p>
        </div>
      </section>

      <div className="max-w-3xl mx-auto px-6 py-14 sm:py-16 space-y-12">
        <Del rubrik="I appen">
          <ol className="list-decimal pl-5 space-y-2">
            <li>Öppna appen Enkla Bokslut och logga in.</li>
            <li>Tryck på <strong>Mer</strong> och sedan <strong>Avsluta konto</strong>.</li>
            <li>Tryck på <strong>Avsluta mitt konto</strong>.</li>
          </ol>
        </Del>

        <Del rubrik="Utan appen">
          <p>
            Mejla oss från adressen du loggar in med och skriv att du vill avsluta ditt konto. Du behöver inte förklara varför.
          </p>
          <a href={mejlto} className="inline-block rounded-full px-6 py-3 font-bold text-white hover:opacity-90" style={{ backgroundColor: BRAND.navy }}>
            Mejla oss
          </a>
          <p>Går det inte att trycka på knappen? Mejla till {MEJL}.</p>
        </Del>

        <Del rubrik="Det här tar vi bort">
          <p>
            Vi tar bort ditt konto och dina kontouppgifter inom 30 dagar. Du får ett mejl när det är klart.
          </p>
        </Del>

        <Del rubrik="Det här sparar vi">
          <p>
            Bokföringen med kvitton och fakturor sparar vi i minst 7 år, för det kräver bokföringslagen.
            Vill du ha en kopia? Skriv det i mejlet.
          </p>
        </Del>
      </div>
    </div>
  );
}
