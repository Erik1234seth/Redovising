'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';

import { BRAND } from '@/components/Logo';

const NAV_BG = BRAND.navy;

export default function ValkommenPage() {
  const router = useRouter();
  const { user, profile, refreshProfile } = useAuth();
  const [slow, setSlow] = useState(false);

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

  // Klart: välkomstskärmen med nästa steg (Bli kund-popupen, 2026-12-19).
  // Inget av stegen krävs för att komma in i portalen; de står här så att
  // kunden vet vad som är kvar att göra.
  const steg = [
    { titel: 'Fyll i företagsuppgifterna', text: 'Företagsnamn och organisationsnummer.', href: '/konto', extern: false },
    { titel: 'Anmäl oss som ombud', text: 'Så kan vi lämna in deklarationerna åt dig.', href: 'https://www.enklabokslut.se/ombud', extern: true },
    { titel: 'Skicka in dina underlag', text: 'Mejla kvitton och fakturor till erik@enklabokslut.se.', href: '/skicka-in/underlag', extern: false },
  ];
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
          Ditt konto är klart. Du betalar 4 788 kr för 2026 först när bokslut och deklaration är klara.
        </p>

        <h2 className="text-lg font-bold mb-3" style={{ color: NAV_BG }}>Nästa steg</h2>
        <ol className="space-y-2.5 mb-8">
          {steg.map((s, i) => (
            <li key={s.titel}>
              <a
                href={s.href}
                {...(s.extern ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                onClick={s.extern ? undefined : (e) => { e.preventDefault(); router.push(s.href); }}
                className="flex items-center gap-3.5 bg-white border border-slate-200 rounded-xl px-4 py-3.5 hover:border-slate-300 transition-colors"
              >
                <span className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold" style={{ backgroundColor: BRAND.skySurface, color: BRAND.blue }}>
                  {i + 1}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-[15px]" style={{ color: NAV_BG }}>{s.titel}</span>
                  <span className="block text-sm text-slate-500 leading-snug">{s.text}</span>
                </span>
                <svg className="w-5 h-5 flex-shrink-0 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </a>
            </li>
          ))}
        </ol>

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
