'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useState, useEffect } from 'react';
import { trackEvent, slugify } from '@/lib/track';
import { Wordmark, BRAND } from '@/components/Logo';
import { KUNDFLODE_EVENT } from '@/lib/kundflode';

const navLinks = [
  { href: '/#tjansten', label: 'Tjänsten' },
  { href: '/priser', label: 'Priser' },
  { href: '/vanliga-fragor', label: 'Vanliga frågor' },
  { href: '/om-oss', label: 'Om oss' },
];

const NAV_BG = BRAND.navy;

export default function Navigation() {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Bli kund-popupen öppnas ovanpå sidan; mobilmenyn ska inte ligga kvar öppen bakom.
  useEffect(() => {
    const stang = () => setMobileOpen(false);
    window.addEventListener(KUNDFLODE_EVENT, stang);
    return () => window.removeEventListener(KUNDFLODE_EVENT, stang);
  }, []);

  const matchNavHref = () => {
    const current = pathname + (typeof window !== 'undefined' ? window.location.hash : '');
    const exact = navLinks.find(l => l.href === current);
    if (exact) return exact.href;
    const pathOnly = navLinks.find(l => l.href === pathname);
    return pathOnly ? pathOnly.href : pathname;
  };

  const [activeHref, setActiveHref] = useState(pathname);

  useEffect(() => {
    setActiveHref(matchNavHref());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    const onHashChange = () => setActiveHref(matchNavHref());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const isActive = (href: string) => activeHref === href;

  // Loggar att hamburgaren öppnades, och vad besökaren klickar på därefter.
  // Händelserna delar session_id och är tidsstämplade, så ordningen — och
  // därmed "öppnade menyn men klickade aldrig vidare" — går att läsa ut.
  const trackMenuOpen = () => trackEvent('nav_meny_oppnad');
  const trackNavClick = (label: string, source: 'mobil' | 'desktop') =>
    trackEvent(`nav_klick_${source}_${slugify(label)}`);

  const loginHref = user ? 'https://app.enklabokslut.se' : 'https://app.enklabokslut.se/auth/login';
  const loginLabel = user ? 'Mitt konto' : 'Logga in';

  return (
    <nav className="sticky top-0 z-50 border-b-2" style={{ backgroundColor: NAV_BG, borderColor: BRAND.navyLine }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 lg:h-[72px]">

          {/* ── Logo: bara ordmärket ── */}
          <Link href="/" className="flex-shrink-0" aria-label="Enkla Bokslut, till startsidan">
            <Wordmark className="text-[22px] lg:text-[24px]" />
          </Link>

          {/* ── Center nav (desktop) ── */}
          <div className="hidden lg:flex items-center gap-7 xl:gap-10">
            {navLinks.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                onClick={() => { trackNavClick(label, 'desktop'); setActiveHref(href); }}
                className="relative text-[15px] xl:text-[16px] font-medium text-white transition-opacity duration-150 hover:opacity-80"
              >
                {label}
                <span
                  className="absolute -bottom-1 left-0 h-[2px] rounded-full transition-all duration-200"
                  style={{ backgroundColor: BRAND.accent, width: isActive(href) ? '100%' : '0%' }}
                />
              </Link>
            ))}
          </div>

          {/* ── Right: logga in + Kom igång (desktop) ── */}
          <div className="hidden lg:flex items-center gap-6 xl:gap-10">
            {!loading && (
              <Link
                href={loginHref}
                onClick={() => trackNavClick(loginLabel, 'desktop')}
                className="text-[15px] xl:text-[16px] font-medium text-white transition-opacity duration-150 hover:opacity-80"
              >
                {loginLabel}
              </Link>
            )}
            <Link
              href="/?start=bli-kund&k=meny"
              onClick={() => trackNavClick('Bli kund', 'desktop')}
              className="flex items-center justify-center h-10 px-5 rounded-full text-[15px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
              style={{ backgroundColor: BRAND.accent, color: NAV_BG }}
            >
              Bli kund
            </Link>
          </div>

          {/* ── Hamburger (mobile) ── */}
          <button
            className="lg:hidden p-2 rounded-lg transition-colors"
            style={{ color: 'rgba(255,255,255,0.85)' }}
            onClick={() => {
              if (!mobileOpen) trackMenuOpen();
              setMobileOpen(!mobileOpen);
            }}
            aria-label="Öppna meny"
            aria-expanded={mobileOpen}
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {mobileOpen
                ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              }
            </svg>
          </button>
        </div>
      </div>

      {/* ── Mobile menu ── */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-white/10 px-4 py-4 space-y-1" style={{ backgroundColor: NAV_BG }}>
          {navLinks.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              onClick={() => { trackNavClick(label, 'mobil'); setActiveHref(href); setMobileOpen(false); }}
              className="block px-4 py-3 rounded-xl text-[16px] font-medium transition-colors"
              style={{
                color: isActive(href) ? '#fff' : 'rgba(255,255,255,0.8)',
                backgroundColor: isActive(href) ? 'rgba(255,255,255,0.08)' : 'transparent',
              }}
            >
              {label}
            </Link>
          ))}

          <div className="pt-3 border-t border-white/10 space-y-2">
            {!loading && (
              <Link
                href={loginHref}
                onClick={() => { trackNavClick(loginLabel, 'mobil'); setMobileOpen(false); }}
                className="block px-4 py-3 text-[16px] font-semibold rounded-full text-center border-2 border-white/40 text-white"
              >
                {loginLabel}
              </Link>
            )}
            <Link
              href="/?start=bli-kund&k=meny"
              onClick={() => { trackNavClick('Bli kund', 'mobil'); setMobileOpen(false); }}
              className="block px-4 py-3 text-[16px] font-bold rounded-full text-center"
              style={{ backgroundColor: BRAND.accent, color: NAV_BG }}
            >
              Bli kund
            </Link>
          </div>
        </div>
      )}
    </nav>
  );
}
