'use client';

import { useState } from 'react';

export default function KopieraNummer({ nummer }: { nummer: string }) {
  const [kopierat, setKopierat] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(nummer);
          setKopierat(true);
          setTimeout(() => setKopierat(false), 2000);
        } catch {
          // Numret står i klartext bredvid och går att markera för hand.
        }
      }}
      className="flex-shrink-0 h-11 px-4 rounded-lg border border-slate-300 bg-white text-[15px] font-semibold text-slate-700 hover:bg-slate-50"
    >
      <span aria-live="polite">{kopierat ? 'Kopierat' : 'Kopiera'}</span>
    </button>
  );
}
