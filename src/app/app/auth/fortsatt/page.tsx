'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { BRAND } from '@/components/Logo';

/**
 * Hit kommer kunden direkt från Bli kund-popupen på enklabokslut.se. Kontot är
 * redan skapat; här löses engångslänken från /api/bli-kund in, så att kunden
 * blir inloggad på app-subdomänen (som har egna kakor), och skickas vidare
 * till välkomstskärmen. Valde kunden månadsbetalning går vägen via betalsidan.
 */
function Fortsatt() {
  const router = useRouter();
  const params = useSearchParams();
  const { refreshProfile } = useAuth();
  const [fel, setFel] = useState(false);
  const kord = useRef(false);

  useEffect(() => {
    if (kord.current) return;
    kord.current = true;
    const tokenHash = params.get('token_hash');
    if (!tokenHash) { router.replace('/auth/login'); return; }

    (async () => {
      const { error } = await createClient().auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
      if (error) { setFel(true); return; }
      await refreshProfile();
      if (params.get('plan') === 'monthly') {
        try { sessionStorage.setItem('billingPeriod', 'monthly'); } catch {}
        router.replace('/betalning');
        return;
      }
      router.replace('/valkommen');
    })();
  }, [params, refreshProfile, router]);

  return (
    <div className="min-h-dvh flex items-center justify-center px-6 bg-slate-50">
      {fel ? (
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-bold mb-2" style={{ color: BRAND.navy }}>Ditt konto är skapat</h1>
          <p className="text-slate-600 mb-6">Logga in med din mejladress och lösenordet du just valde.</p>
          <button
            onClick={() => router.replace('/auth/login')}
            className="w-full h-12 rounded-lg font-bold text-white"
            style={{ backgroundColor: BRAND.navy }}
          >
            Logga in
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 text-slate-500 text-sm">
          <div className="w-4 h-4 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
          Loggar in…
        </div>
      )}
    </div>
  );
}

export default function FortsattPage() {
  return (
    <Suspense>
      <Fortsatt />
    </Suspense>
  );
}
