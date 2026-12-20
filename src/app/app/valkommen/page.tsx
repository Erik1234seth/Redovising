'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { createClient } from '@/lib/supabase';

import { BRAND } from '@/components/Logo';

const NAV_BG = BRAND.navy;

export default function ValkommenPage() {
  const router = useRouter();
  const { user, profile, refreshProfile } = useAuth();
  const [slow, setSlow] = useState(false);
  const [orgNr, setOrgNr] = useState('');
  const [sparar, setSparar] = useState(false);
  const [orgFel, setOrgFel] = useState<string | null>(null);

  const active = profile?.subscription_status === 'active' || profile?.subscription_status === 'trialing' || profile?.subscription_status === 'invoice';

  // Vänta in webhooken: uppdatera profilen tills prenumerationen är aktiv.
  useEffect(() => {
    if (active) return;
    const poll = setInterval(() => { refreshProfile(); }, 2500);
    const slowTimer = setTimeout(() => setSlow(true), 12000);
    return () => { clearInterval(poll); clearTimeout(slowTimer); };
  }, [active, refreshProfile]);

  // Innan prenumerationen registrerats: enkel aktiveringsskärm.
  if (!active) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-50 flex items-center justify-center px-4">
        <div className="w-full max-w-md text-center flex flex-col items-center gap-3">
          <div className="flex items-center gap-2.5 text-slate-500 text-sm">
            <div className="w-4 h-4 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
            Aktiverar ditt konto...
          </div>
          {slow && (
            <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
              Det tar lite längre än vanligt. Du kan lämna sidan öppen — den blir klar så fort betalningen är registrerad.
            </p>
          )}
        </div>
      </div>
    );
  }

  // Klart: välkomstskärmen (Bli kund-popupen, 2026-12-19). Det enda kunden
  // gör här är organisationsnumret; resten (ombud, bank m.m.) står i portalens
  // Kom igång-lista. Underlagsadressen är bara information.
  const sparatOrgNr = profile?.org_nr ?? null;

  async function sparaOrgNr(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    // Personnummer för enskild firma: 10 siffror (12 med sekel godtas).
    let d = orgNr.replace(/\D/g, '');
    if (d.length === 12) d = d.slice(2);
    if (d.length !== 10) { setOrgFel('Skriv tio siffror, till exempel 800101-1234.'); return; }
    setOrgFel(null);
    setSparar(true);
    const supabase = createClient();
    const { error } = await supabase
      .from('profiles')
      .update({
        org_nr: `${d.slice(0, 6)}-${d.slice(6)}`,
        ...(profile?.momsnr ? {} : { momsnr: `SE${d}01` }),
      })
      .eq('id', user.id);
    setSparar(false);
    if (error) { setOrgFel('Det gick inte att spara. Försök igen.'); return; }
    await refreshProfile();
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 overflow-y-auto">
      <div className="w-full max-w-md mx-auto px-5 pt-12 pb-10">
        <div className="w-14 h-14 rounded-full flex items-center justify-center mb-5" style={{ backgroundColor: BRAND.mintSurface }}>
          <svg className="w-7 h-7" fill="none" stroke={BRAND.green} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h1 className="text-[28px] font-extrabold leading-tight mb-2" style={{ color: NAV_BG }}>
          Välkommen{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}!
        </h1>
        <p className="text-slate-600 text-base leading-relaxed mb-7">
          Ditt konto är klart. Du betalar 4 788 kr för 2026 efter att bokslut och firmans deklaration är inlämnade.
        </p>

        {/* Organisationsnumret: det enda som behövs innan vi kan börja. */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 mb-4">
          {sparatOrgNr ? (
            <div className="flex items-center gap-3">
              <span className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center" style={{ backgroundColor: BRAND.mintSurface }}>
                <svg className="w-4 h-4" fill="none" stroke={BRAND.green} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              </span>
              <span>
                <span className="block font-semibold text-[15px]" style={{ color: NAV_BG }}>Organisationsnummer sparat</span>
                <span className="block text-sm text-slate-500">{sparatOrgNr}</span>
              </span>
            </div>
          ) : (
            <form onSubmit={sparaOrgNr}>
              <label htmlFor="v-orgnr" className="block font-semibold text-[15px] mb-0.5" style={{ color: NAV_BG }}>
                Ditt organisationsnummer
              </label>
              <p className="text-sm text-slate-500 mb-3">För enskild firma är det ditt personnummer.</p>
              <div className="flex gap-2">
                <input
                  id="v-orgnr"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="ÅÅMMDD-XXXX"
                  value={orgNr}
                  onChange={(e) => setOrgNr(e.target.value)}
                  className="flex-1 min-w-0 h-12 px-3.5 rounded-lg border border-slate-300 bg-white text-base placeholder:text-slate-400 focus:outline-none focus:border-[#2a72b5] focus:ring-2 focus:ring-[#9cc9ec]"
                  style={{ color: NAV_BG }}
                />
                <button
                  type="submit"
                  disabled={sparar}
                  className="h-12 px-5 rounded-lg font-bold text-white disabled:opacity-60"
                  style={{ backgroundColor: BRAND.blue }}
                >
                  {sparar ? 'Sparar…' : 'Spara'}
                </button>
              </div>
              {orgFel && <p className="text-sm mt-2" style={{ color: '#b42318' }}>{orgFel}</p>}
            </form>
          )}
        </div>

        {/* Bara information: så skickar kunden in underlag framöver. */}
        <div className="flex gap-3 rounded-xl px-4 py-3.5 mb-8" style={{ backgroundColor: BRAND.skySurface }}>
          <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" stroke={BRAND.blue} viewBox="0 0 24 24" strokeWidth={1.8} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 7l9 6 9-6M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
          </svg>
          <p className="text-sm leading-relaxed" style={{ color: NAV_BG }}>
            <span className="font-semibold">Så skickar du underlag:</span> mejla kvitton och fakturor till{' '}
            <span className="font-semibold">erik@enklabokslut.se</span> när du har dem. Du behöver inte göra det nu.
          </p>
        </div>

        <button
          onClick={() => router.replace('/')}
          className="w-full h-12 rounded-lg font-bold text-white text-base"
          style={{ backgroundColor: NAV_BG }}
        >
          Till kundportalen
        </button>
        <p className="text-center text-sm text-slate-500 mt-3">
          Vi har skickat ett välkomstmejl till {user?.email ?? 'dig'}.
        </p>
      </div>
    </div>
  );
}
