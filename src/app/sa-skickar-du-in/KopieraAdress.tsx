'use client';

import { useState } from 'react';

// Liten knapp bredvid mejladressen, för den som inte har ett mejlprogram
// kopplat till mailto-länkar på datorn.
export function KopieraAdress({ adress, color }: { adress: string; color: string }) {
  const [kopierad, setKopierad] = useState(false);

  async function kopiera() {
    try {
      await navigator.clipboard.writeText(adress);
      setKopierad(true);
      setTimeout(() => setKopierad(false), 2000);
    } catch {
      // Urklipp ej tillgängligt; adressen står ändå synlig och klickbar.
    }
  }

  return (
    <button
      type="button"
      onClick={kopiera}
      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-slate-300 text-[14px] font-semibold transition-colors duration-200 hover:bg-slate-50"
      style={{ color }}
      aria-live="polite"
    >
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {kopierad ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
            <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
          </>
        )}
      </svg>
      {kopierad ? 'Kopierad' : 'Kopiera adressen'}
    </button>
  );
}
