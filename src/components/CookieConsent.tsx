'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

const SKY = '#9cc9ec';
const NAV_BG = '#173b57';

const GA_ID = 'G-8XZDRG1PSH';
const STORAGE_KEY = 'cookie-consent'; // 'accepted' | 'declined'

declare global {
  interface Window {
    dataLayer?: unknown[];
    __gaLoaded?: boolean;
    __popupPending?: boolean;
    fbq?: (...args: unknown[]) => void;
  }
}

// Injicerar Google Analytics först EFTER samtycke. Laddas aldrig annars.
function loadGoogleAnalytics() {
  if (typeof window === 'undefined' || window.__gaLoaded) return;
  window.__gaLoaded = true;

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(s);

  window.dataLayer = window.dataLayer || [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function gtag(...args: any[]) { window.dataLayer!.push(args); }
  gtag('js', new Date());
  gtag('config', GA_ID);
}

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'accepted') {
      loadGoogleAnalytics();
    } else if (stored !== 'declined') {
      // Banners och popups slåss om nederkanten av skärmen. Startsidans
      // ref-popup sätter window.__popupPending synkront i sin egen effekt
      // innan den visas, så en deferrad koll här (nästa tick) hinner alltid
      // se flaggan oavsett i vilken ordning komponenternas effects kör.
      const showIfNotBlocked = () => {
        if (window.__popupPending) {
          window.addEventListener('popup-resolved', () => setVisible(true), { once: true });
        } else {
          setVisible(true);
        }
      };
      setTimeout(showIfNotBlocked, 0);
    }

    // Låt en "Hantera cookies"-knapp öppna bannern igen
    const reopen = () => setVisible(true);
    window.addEventListener('open-cookie-settings', reopen);
    return () => window.removeEventListener('open-cookie-settings', reopen);
  }, []);

  const accept = () => {
    localStorage.setItem(STORAGE_KEY, 'accepted');
    loadGoogleAnalytics();
    setVisible(false);
  };

  const decline = () => {
    localStorage.setItem(STORAGE_KEY, 'declined');
    setVisible(false);
  };

  if (!visible) return null;

  return (
    // På mobil en smal rad längst ner i stället för ett block som täcker en
    // tredjedel av skärmen: det är det första en annonsbesökare ser.
    <div className="fixed inset-x-0 bottom-0 z-[100] px-3 pb-3 sm:px-6 sm:pb-6">
      <div
        className="mx-auto max-w-3xl rounded-xl sm:rounded-2xl p-3.5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6"
        style={{ backgroundColor: NAV_BG, boxShadow: '0 20px 50px rgba(0,0,0,0.35)' }}
      >
        <div className="flex-1">
          <p className="hidden sm:block text-white font-bold text-sm mb-1">Vi använder cookies 🍪</p>
          <p className="sm:hidden text-white/80 text-[13px] leading-snug">
            Analyscookies bara om du säger ja.{' '}
            <Link href="/cookiepolicy" className="underline" style={{ color: SKY }}>
              Läs mer
            </Link>
          </p>
          <p className="hidden sm:block text-white/60 text-[13px] leading-relaxed">
            Nödvändiga cookies krävs för att sajten ska fungera. Vi vill även gärna använda
            analyscookies för att förbättra tjänsten – men bara om du säger ja. Läs mer i vår{' '}
            <Link href="/cookiepolicy" className="underline hover:text-white transition-colors" style={{ color: SKY }}>
              cookiepolicy
            </Link>
            .
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0">
          <button
            onClick={decline}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-[13px] font-semibold text-white/80 transition-colors hover:text-white"
            style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
          >
            Endast nödvändiga
          </button>
          <button
            onClick={accept}
            className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-[13px] font-bold bg-white text-[#173b57] transition-colors hover:bg-[#eaf2f8]"
          >
            Acceptera alla
          </button>
        </div>
      </div>
    </div>
  );
}
