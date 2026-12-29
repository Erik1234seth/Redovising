'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useStripePortal } from '@/lib/useStripePortal';
import { harTillgang } from '@/lib/obetald';
import { BRAND, Wordmark } from '@/components/Logo';

/**
 * Hit kommer kunden när månaden med notisen har gått ut. Medvetet inte
 * /betalning: där startas ett nytt abonnemang, och då får kunden två.
 */
export default function ObetaltPage() {
  const router = useRouter();
  const { profile, refreshProfile, signOut } = useAuth();
  const { oppna, oppnar, fel } = useStripePortal();
  const upplast = !!profile && harTillgang(profile);

  // Efter betalningen hos Stripe dröjer det några sekunder innan vi får veta det
  useEffect(() => {
    if (upplast) { router.replace('/'); return; }
    const poll = setInterval(() => { refreshProfile(); }, 4000);
    return () => clearInterval(poll);
  }, [upplast, refreshProfile, router]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="px-5 py-4" style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-md mx-auto"><Wordmark className="text-[22px]" /></div>
      </div>

      <div className="flex-1 flex items-start sm:items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-7 sm:p-8">
          <h1 className="text-2xl font-extrabold tracking-tight mb-3" style={{ color: BRAND.navy }}>Din betalning saknas</h1>
          <p className="text-[15px] leading-relaxed text-slate-600 mb-6">
            Vi har inte kunnat dra betalningen för ditt abonnemang. Byt kort eller betala fakturan, så öppnas
            appen igen. Allt du har skickat in finns kvar.
          </p>
          <button
            type="button"
            onClick={oppna}
            disabled={oppnar}
            className="w-full h-12 rounded-lg text-base font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: BRAND.navy }}
          >
            {oppnar ? 'Öppnar…' : 'Hantera prenumeration'}
          </button>
          {fel && (
            <p className="text-sm text-slate-600 mt-3">Sidan gick inte att öppna. Försök igen eller mejla oss.</p>
          )}
          <p className="text-sm text-slate-500 mt-6">
            Har du frågor? Mejla <a href="mailto:erik@enklabokslut.se" className="underline">erik@enklabokslut.se</a> eller
            ring <a href="tel:+46725191616" className="underline whitespace-nowrap">072-519 16 16</a>.
          </p>
          <button
            type="button"
            onClick={async () => { await signOut(); router.replace('/auth/login'); }}
            className="text-sm text-slate-500 hover:text-slate-700 mt-4"
          >
            Logga ut
          </button>
        </div>
      </div>
    </div>
  );
}
