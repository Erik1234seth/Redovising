'use client';

import { useState } from 'react';
import { jsonHeaders } from '@/lib/supabase';
import { BRAND } from '@/components/Logo';

/** Årskundens väg till månadsbetalning, under Prenumeration på Mitt konto. */
export default function BytTillManad({ pris, onKlart }: { pris: number; onKlart: () => void }) {
  const [oppen, setOppen] = useState(false);
  const [byter, setByter] = useState(false);
  const [fel, setFel] = useState('');

  const byt = async () => {
    setByter(true);
    setFel('');
    const post = async (url: string, body = {}) => {
      const res = await fetch(url, { method: 'POST', headers: await jsonHeaders(), body: JSON.stringify(body) });
      return res.json();
    };
    try {
      const svar = await post('/api/abonnemang/byt-till-manad');
      if (svar.klart) { onKlart(); return; }
      if (!svar.checkout) throw new Error(svar.error);
      const { url, error } = await post('/api/stripe/checkout', { billingPeriod: 'monthly' });
      if (!url) throw new Error(error);
      window.location.href = url;
    } catch (err) {
      setFel((err instanceof Error && err.message) || 'Något gick fel, försök igen.');
      setByter(false);
    }
  };

  if (!oppen) {
    return (
      <button
        type="button"
        onClick={() => setOppen(true)}
        className="w-full mt-2 py-2.5 text-sm font-bold rounded-xl border border-slate-300 hover:bg-slate-50 transition-colors"
        style={{ color: BRAND.navy }}
      >
        Byt till månadsbetalning
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm font-bold" style={{ color: BRAND.navy }}>{pris} kr/mån, exklusive moms</p>
      <p className="text-sm text-slate-600 mt-1 leading-relaxed">
        Betalningen dras från ditt kort varje månad. Årets månader före bytet faktureras när bokslutet och
        firmans deklaration är inlämnade.
      </p>
      {fel && <p role="alert" className="text-sm text-red-700 mt-2">{fel}</p>}
      <div className="flex flex-col sm:flex-row gap-2 mt-3">
        <button
          type="button"
          onClick={byt}
          disabled={byter}
          className="flex-1 py-2.5 text-sm font-bold text-white rounded-xl transition-opacity disabled:opacity-60"
          style={{ backgroundColor: BRAND.navy }}
        >
          {byter ? 'Byter…' : 'Byt till månadsbetalning'}
        </button>
        <button
          type="button"
          onClick={() => setOppen(false)}
          disabled={byter}
          className="flex-1 py-2.5 text-sm font-semibold text-slate-600 rounded-xl border border-slate-200 bg-white hover:bg-slate-50"
        >
          Behåll årsbetalning
        </button>
      </div>
    </div>
  );
}
