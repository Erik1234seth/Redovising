'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useStripePortal } from '@/lib/useStripePortal';
import { arStangd, lasesDatum, stangdVarde } from '@/lib/obetald';
import { BRAND } from '@/components/Logo';

const STANGD = 'betalnotis-stangd';

/** Notisen överst på Hem under månaden kunden har på sig att betala. */
export default function ObetaldNotis({ obetaldSedan }: { obetaldSedan: string | null | undefined }) {
  const { oppna, oppnar, fel } = useStripePortal();
  const { refreshProfile } = useAuth();
  const [stangd, setStangd] = useState(() => {
    try { return arStangd(localStorage.getItem(STANGD), obetaldSedan); } catch { return false; }
  });
  const stang = () => {
    try { localStorage.setItem(STANGD, stangdVarde(obetaldSedan)); } catch {}
    setStangd(true);
  };

  const hamtaOm = useRef(refreshProfile);
  useEffect(() => { hamtaOm.current = refreshProfile; });

  // Kunden kan just ha betalat hos Stripe, och beskedet dröjer några sekunder.
  // Kolla en stund, så försvinner notisen utan omladdning.
  useEffect(() => {
    let kvar = 5;
    const koll = setInterval(() => {
      hamtaOm.current();
      if (--kvar === 0) clearInterval(koll);
    }, 4000);
    return () => clearInterval(koll);
  }, []);

  const senast = obetaldSedan
    ? lasesDatum(obetaldSedan).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' })
    : null;

  if (stangd) return null;

  return (
    <div role="status" className="relative flex flex-col sm:flex-row sm:items-center gap-3 pl-5 pr-14 py-3.5 bg-amber-50 border-b border-amber-200">
      <p className="flex-1 text-sm leading-relaxed text-amber-950">
        <span className="font-semibold">Vi kunde inte dra betalningen för ditt abonnemang.</span>{' '}
        {fel
          ? 'Sidan gick inte att öppna, försök igen eller mejla erik@enklabokslut.se.'
          : `Se över ditt kort${senast ? ` senast ${senast}` : ''}, så fortsätter allt som vanligt.`}
      </p>
      <button
        type="button"
        onClick={oppna}
        disabled={oppnar}
        className="self-start sm:self-auto flex-shrink-0 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        style={{ backgroundColor: BRAND.navy }}
      >
        {oppnar ? 'Öppnar…' : 'Hantera prenumeration'}
      </button>
      <button
        type="button"
        onClick={stang}
        aria-label="Stäng notisen"
        className="absolute right-2 top-2 sm:top-1/2 sm:-translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg text-amber-950/60 hover:text-amber-950 hover:bg-amber-100"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
