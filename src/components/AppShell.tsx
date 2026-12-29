'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import AppSidebar from './AppSidebar';
import HjalpChat from './HjalpChat';
import ObetaldNotis from './ObetaldNotis';
import { arObetald, harRespit, harTillgang } from '@/lib/obetald';
import { BRAND, Wordmark } from '@/components/Logo';

const NAV_BG = BRAND.navy;

// Fullskärmsflöden utan sidomeny (och utom den hårda låsningen)
const BARE_PREFIXES = ['/auth', '/onboarding', '/betalning', '/obetalt', '/valkommen', '/koppla-bank', '/fragor'];
// Sidor utan låsning. /koppla-bank är sidan vi länkar kunderna till om
// bankkopplingen; den ska synas även utloggad och sköter inloggningen själv.
// /fragor är frågorna vi mejlar kunden om: den loggar in och skickar tillbaka dit.
const OPEN_PREFIXES = ['/auth', '/koppla-bank', '/fragor'];

function Loader() {
  return (
    <div className="flex-1 flex items-center justify-center h-screen bg-slate-50">
      <div className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, loading } = useAuth();
  const [menyOppen, setMenyOppen] = useState(false);

  const isBare = BARE_PREFIXES.some(p => pathname === p || pathname.startsWith(p + '/'));
  const isOpen = OPEN_PREFIXES.some(p => pathname === p || pathname.startsWith(p + '/'));

  // Hård låsning: styr obetalda/oonboardade till rätt steg
  useEffect(() => {
    if (loading || isOpen) return;
    if (!user) { router.replace('/auth/login'); return; }
    if (!profile) return;

    if (!profile.onboarding_done) {
      if (pathname !== '/onboarding') router.replace('/onboarding');
      return;
    }
    // Obetald kund ska betala det som finns, inte starta ett nytt abonnemang på /betalning
    if (arObetald(profile.subscription_status)) {
      if (!harTillgang(profile)) {
        if (pathname !== '/obetalt') router.replace('/obetalt');
      } else if (pathname === '/betalning') {
        router.replace('/');
      }
      return;
    }
    if (!harTillgang(profile)) {
      // Låt betal-, välkomst- och onboardingsidan ligga kvar (så man kan gå tillbaka
      // och ändra sina uppgifter); allt annat skickas till betalning
      if (pathname !== '/betalning' && pathname !== '/valkommen' && pathname !== '/onboarding') {
        router.replace('/betalning');
      }
    }
  }, [loading, isOpen, user, profile, pathname, router]);

  // Flödessidor renderas utan sidomeny
  if (isBare) return <>{children}</>;

  // Skyddade sidor: visa loader medan vi väntar in auth/profil eller en pågående omdirigering
  if (loading || !user || !profile) return <Loader />;
  if (!profile.onboarding_done || !harTillgang(profile)) return <Loader />;

  return (
    <div className="flex flex-col md:flex-row h-dvh overflow-hidden bg-slate-50">
      {/* På mobilen ligger menyn bakom en knapp i en list överst */}
      <header className="md:hidden flex items-center justify-between px-4 h-14 flex-shrink-0" style={{ backgroundColor: NAV_BG }}>
        <Link href="/" aria-label="Enkla Bokslut, till startsidan" className="flex items-center gap-2.5 h-full transition-opacity hover:opacity-80">
          <Wordmark className="text-[20px]" />
        </Link>
        <button
          onClick={() => setMenyOppen(true)}
          aria-label="Öppna menyn"
          className="w-10 h-10 -mr-2 flex items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </header>

      {menyOppen && <div className="md:hidden fixed inset-0 z-40 bg-black/40" onClick={() => setMenyOppen(false)} />}

      {/* Ett klick på en länk i menyn stänger den på mobilen */}
      <div
        className={`fixed inset-y-0 left-0 z-50 flex transition-transform duration-200 md:static md:z-auto md:translate-x-0 ${menyOppen ? 'translate-x-0' : '-translate-x-full'}`}
        onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setMenyOppen(false); }}
      >
        <AppSidebar />
      </div>

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {pathname === '/' && harRespit(profile) && <ObetaldNotis obetaldSedan={profile.obetald_sedan} />}
        <main className="flex-1 min-h-0 overflow-auto">
          {children}
        </main>
      </div>
      <HjalpChat />
    </div>
  );
}
