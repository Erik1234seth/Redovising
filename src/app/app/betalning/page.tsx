'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { packages } from '@/data/packages';
import FlowCheckpoints from '@/components/FlowCheckpoints';
import { useMainSiteUrl } from '@/lib/useMainSiteUrl';
import { createClient } from '@/lib/supabase';
import { TIDIGARE_PRIS, TIDIGARE_PRIS_STORAGE } from '@/lib/tidigare-pris';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { Arspris } from '@/components/Arspris';

const CORAL = '#E95C63';
const NAV_BG = '#173b57';

const features = [
  'Mejla bara in dina underlag',
  'Löpande bokföring',
  'Årsbokslut, moms och deklaration',
  'Vi lämnar in till Skatteverket',
  'Ingen bindningstid',
];

export default function BetalningPage() {
  const router = useRouter();
  const { user, profile, loading, refreshProfile } = useAuth();
  const mainSiteUrl = useMainSiteUrl();

  // Kom kunden via länken med det tidigare priset ligger koden i localStorage
  // sedan signup. Den sparas på profilen här, och det är profilen checkouten
  // och yearly-signup läser.
  const [tidigareKod, setTidigareKod] = useState<string | null>(null);
  useEffect(() => {
    try { setTidigareKod(localStorage.getItem(TIDIGARE_PRIS_STORAGE)); } catch {}
  }, []);
  const tidigarePris = !!profile?.tidigare_pris || !!tidigareKod;
  const pkg = tidigarePris ? { ...packages[0], ...TIDIGARE_PRIS } : packages[0];

  const sparaTidigarePris = async () => {
    if (!tidigareKod || profile?.tidigare_pris) return;
    const { data } = await createClient().auth.getSession();
    const res = await fetch('/api/tidigare-pris', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify({ kod: tidigareKod }),
    }).catch(() => null);
    if (!res?.ok) throw new Error('Kunde inte spara det tidigare priset');
  };

  // Fram till och med april finns bara årsbetalning: ingen växel, inget
  // månadsval att förvälja.
  const endastAr = baraArsbetalning();
  const [billing, setBilling] = useState<'monthly' | 'yearly'>(endastAr ? 'yearly' : 'monthly');
  const [preselected, setPreselected] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Valde kunden upplägg redan på webbplatsen följde det med hit via ?plan= på
  // signup-sidan. Förvälj det i stället för att ställa samma fråga en gång till.
  useEffect(() => {
    if (endastAr) return;
    try {
      const saved = sessionStorage.getItem('billingPeriod');
      if (saved === 'monthly' || saved === 'yearly') {
        setBilling(saved);
        setPreselected(true);
      }
    } catch {}
  }, [endastAr]);

  // Byter kunden här är det det valet som gäller, även efter en omladdning.
  const chooseBilling = (next: 'monthly' | 'yearly') => {
    setBilling(next);
    setPreselected(false);
    try { sessionStorage.setItem('billingPeriod', next); } catch {}
  };

  // Redan aktiv? Skicka till välkomstskärmen (inte in i appen).
  useEffect(() => {
    if (!loading && profile && ['active', 'trialing', 'invoice'].includes(profile.subscription_status ?? '')) {
      router.replace('/valkommen');
    }
  }, [loading, profile, router]);

  const handlePay = async () => {
    if (!user) { router.push('/auth/login'); return; }
    setSubmitting(true);
    setError('');

    // Måste vara sparat innan priset sätts, annars får kunden dagens pris
    try {
      await sparaTidigarePris();
    } catch {
      setError('Något gick fel, försök igen.');
      setSubmitting(false);
      return;
    }

    // Årsvis: ingen kortbetalning i förskott — ge åtkomst direkt, fakturera senare.
    if (billing === 'yearly') {
      try {
        const res = await fetch('/api/yearly-signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: user.id,
            email: user.email,
            name: profile?.full_name || '',
          }),
        });
        const { ok, error: apiError } = await res.json();
        if (ok) {
          await refreshProfile();
          router.replace('/valkommen');
        } else {
          setError(apiError || 'Något gick fel, försök igen.');
          setSubmitting(false);
        }
      } catch {
        setError('Något gick fel, försök igen.');
        setSubmitting(false);
      }
      return;
    }

    // Månadsvis: Stripe-checkout som vanligt.
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billingPeriod: billing,
          email: user.email,
          metadata: {
            userId: user.id,
            name: profile?.full_name || '',
          },
        }),
      });
      const { url, error: apiError } = await res.json();
      if (url) {
        window.location.href = url;
      } else {
        setError(apiError || 'Något gick fel, försök igen.');
        setSubmitting(false);
      }
    } catch {
      setError('Något gick fel, försök igen.');
      setSubmitting(false);
    }
  };

  // Efterdebiteringen för månaderna innan kunden kom in är det enda i upplägget
  // som kan kännas som en överraskning när fakturan kommer. Därför visas den
  // framme, inte bakom en utfällning eller i villkoren — den som klickar vidare
  // ska redan ha läst den.
  //
  // Innehållet bor här som en konstant eftersom det renderas på två ställen: som
  // en ruta bredvid kortet när skärmen är bred nog, och under kortet när den inte
  // är det. Texten ska finnas på ett ställe även om placeringen är två.
  const prisforklaring = (
    <div
      className="rounded-2xl bg-white border border-slate-200 px-5 py-5"
      style={{ boxShadow: '0 12px 32px rgba(23,59,87,0.10)' }}
    >
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-1 h-4 rounded-full flex-shrink-0" style={{ backgroundColor: CORAL }} />
        <p className="text-sm font-bold" style={{ color: NAV_BG }}>Prisförklaring</p>
      </div>

      <div className="flex flex-col gap-2.5">
        <p className="text-xs leading-relaxed text-slate-500">
          Månadspriset är {pkg.price.toLocaleString('sv')} kr exklusive moms.
        </p>
        <p className="text-xs leading-relaxed text-slate-500">
          Eftersom bokslutet och deklarationen gäller kalenderåret, januari till december,
          tar vi ansvar för hela årets bokföring när du blir kund under året.
        </p>
        <p className="text-xs leading-relaxed text-slate-600 rounded-xl px-3.5 py-3" style={{ backgroundColor: '#F8FAFC' }}>
          <span className="font-semibold" style={{ color: NAV_BG }}>Exempel:</span> Om du blir kund
          i september och vi tar hand om bokföringen från januari, debiteras du även för
          januari–augusti.
        </p>
        <p className="text-xs leading-relaxed text-slate-500">
          Avgiften för de tidigare månaderna faktureras i samband med att bokslutet och
          deklarationen lämnas in.
        </p>
        <p className="text-xs leading-relaxed text-slate-500">
          Bokslut, NE-bilaga och deklaration ingår i priset.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">

      {/* Brand bar */}
      <div className="px-6 py-4" style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-md mx-auto">
          <a href={mainSiteUrl} className="flex items-center gap-2.5 w-fit transition-opacity hover:opacity-80">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: CORAL }}>
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <span className="text-[15px] font-bold text-white tracking-tight">Enkla Bokslut</span>
          </a>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">

          <div className="mb-8">
            <FlowCheckpoints current={3} />
          </div>

          <div className="text-center mb-8">
            <h1 className="text-3xl font-extrabold mb-2" style={{ color: NAV_BG }}>Starta din prenumeration</h1>
            <p className="text-slate-500 text-sm">
              {endastAr
                ? 'Allt inkluderat. Du betalar inget nu – fakturan kommer när bokslutet är klart.'
                : 'Allt inkluderat, ingen bindningstid. Avsluta när du vill.'}
            </p>
          </div>

          {/* På smala skärmar står förklaringen före kortet. Den som scrollar
              nerifrån och upp mot köpknappen har då redan passerat den — hade den
              legat under kortet hade knappen kommit först. */}
          {billing === 'monthly' && (
            <div className="xl:hidden mb-6">{prisforklaring}</div>
          )}

          {/* Från xl och uppåt finns det plats vid sidan, och då hänger rutan där
              i stället, fäst vid kortet med en pil. Kortet självt har
              overflow-hidden för sina rundade hörn, så omslutningen här är det som
              rutan kan positioneras mot. */}
          <div className="relative">
            <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: NAV_BG, boxShadow: `0 24px 64px ${NAV_BG}30` }}>
              <div className="p-7 sm:p-8">

                {/* Billing toggle — borta så länge bara årsbetalning gäller */}
                {!endastAr && (
                <div className="flex items-center gap-1 p-1 rounded-xl mb-6" style={{ backgroundColor: 'rgba(255,255,255,0.07)' }}>
                  <button
                    onClick={() => chooseBilling('monthly')}
                    className="flex-1 py-2.5 rounded-lg text-xs font-semibold transition-all duration-200"
                    style={billing === 'monthly' ? { backgroundColor: 'white', color: NAV_BG } : { color: 'rgba(255,255,255,0.5)' }}
                  >
                    Månadsvis
                  </button>
                  <button
                    onClick={() => chooseBilling('yearly')}
                    className="flex-1 py-2.5 rounded-lg text-xs font-semibold transition-all duration-200 flex items-center justify-center gap-1.5"
                    style={billing === 'yearly' ? { backgroundColor: 'white', color: NAV_BG } : { color: 'rgba(255,255,255,0.5)' }}
                  >
                    Årsvis
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ backgroundColor: billing === 'yearly' ? `${CORAL}20` : `${CORAL}40`, color: billing === 'yearly' ? CORAL : 'rgba(233,92,99,0.9)' }}>
                      Betala efter bokslut
                    </span>
                  </button>
                </div>
                )}

                {preselected && (
                  <p className="text-xs text-white/45 -mt-3 mb-5 text-center">
                    Vi har förvalt upplägget du valde på webbplatsen — du kan byta här.
                  </p>
                )}

                <div className="mb-6 pb-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                  {endastAr ? (
                    <>
                      <p className="text-sm font-bold text-white mb-3">Årsabonnemang</p>
                      <Arspris manad={pkg.price} ar={pkg.yearlyPrice} accent={CORAL} />
                      <p className="text-xs mt-3 text-white/35">Betala inget nu — vi fakturerar dig först när vi lämnat in ditt årsbokslut</p>
                    </>
                  ) : (
                  <>
                  <div className="flex items-end gap-1.5">
                    <span className="text-5xl font-extrabold tracking-tight text-white">
                      {(billing === 'monthly' ? pkg.price : pkg.yearlyPrice).toLocaleString('sv')}
                    </span>
                    <div className="mb-1">
                      <p className="text-sm font-semibold leading-none" style={{ color: CORAL }}>
                        {billing === 'monthly' ? 'kr/månad' : 'kr/år'}
                      </p>
                      <p className="text-xs text-white/40 mt-1">(exkl. moms)</p>
                    </div>
                  </div>
                  {billing === 'yearly'
                    ? <p className="text-xs mt-2 text-white/35">Betala inget nu — vi fakturerar dig först när vi lämnat in ditt årsbokslut</p>
                    : <p className="text-xs mt-1 text-white/40">Ingen bindningstid — avsluta när du vill</p>}
                  </>
                  )}
                </div>

                <ul className="space-y-3 mb-8">
                  {features.filter((f) => !(endastAr && f === 'Ingen bindningstid')).map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5" style={{ backgroundColor: `${CORAL}35` }}>
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: CORAL }}>
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <span className="text-sm leading-relaxed text-white/75">{feature}</span>
                    </li>
                  ))}
                </ul>

                {error && <p className="text-sm text-red-300 text-center mb-4">{error}</p>}

                <button
                  onClick={handlePay}
                  disabled={submitting}
                  className="block w-full text-center font-bold py-4 rounded-xl transition-all duration-200 hover:scale-[1.02] text-sm disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                  style={{ backgroundColor: CORAL, color: 'white', boxShadow: `0 8px 24px ${CORAL}50` }}
                >
                  {submitting
                    ? (billing === 'yearly' ? 'Aktiverar...' : 'Öppnar betalning...')
                    : (billing === 'yearly' ? 'Kom igång — betala efter bokslut →' : 'Gå till betalning →')}
                </button>
              </div>
            </div>

            {billing === 'monthly' && (
              <div className="hidden xl:block absolute top-0 left-full ml-7 w-[20rem]">
                <div className="relative">
                  <span
                    className="absolute -left-[7px] top-8 w-3.5 h-3.5 rotate-45 bg-white border-l border-b border-slate-200"
                    aria-hidden="true"
                  />
                  {prisforklaring}
                </div>
              </div>
            )}
          </div>

          {billing === 'monthly' && (
          <div className="flex items-center justify-center gap-2 mt-6 text-xs text-slate-400">
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            Säker betalning via Stripe
          </div>
          )}

          <button
            type="button"
            onClick={() => router.push('/onboarding')}
            className="block w-full mt-6 text-sm text-slate-400 hover:text-slate-600 transition-colors text-center"
          >
            ← Tillbaka
          </button>

        </div>
      </div>
    </div>
  );
}
