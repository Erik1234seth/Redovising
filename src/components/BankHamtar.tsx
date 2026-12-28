'use client';

/**
 * Visas medan transaktionerna hämtas från banken — efter en ny koppling eller
 * när kunden trycker Hämta nu. Första hämtningen efter en koppling går upp
 * till två år bakåt och kan ta en stund. Rutan tas bort när hämtningen är klar.
 */
export default function BankHamtar({ forsta = false }: { forsta?: boolean }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-xl border border-brand-sky bg-brand-skySurface px-4 py-3">
      <span className="w-5 h-5 border-2 border-brand-sky border-t-brand-blue rounded-full animate-spin flex-shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-brand-navy">
          {forsta ? 'Bra, nu är banken kopplad!' : 'Vi hämtar transaktionerna från banken'}
        </p>
        <p className="text-xs text-brand-blue mt-0.5">
          {/* Lämnar kunden sidan tar morgonkörningen den långa första hämtningen, se synkaBank */}
          {forsta
            ? 'Vi hämtar transaktionerna, första gången upp till två år bakåt, så det kan ta någon minut. Du behöver inte vänta kvar, de hämtas klart ändå.'
            : 'Det kan ta någon minut. Du kan stanna kvar på sidan.'}
        </p>
      </div>
    </div>
  );
}
