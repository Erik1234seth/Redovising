'use client';

import { useState } from 'react';
import { jsonHeaders } from '@/lib/supabase';

/** Öppnar Stripes sida där kunden byter kort, betalar och ser sina fakturor. */
export function useStripePortal() {
  const [oppnar, setOppnar] = useState(false);
  const [fel, setFel] = useState(false);

  const oppna = async () => {
    setOppnar(true);
    setFel(false);
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST', headers: await jsonHeaders() });
      const { url } = await res.json();
      if (!url) throw new Error('Ingen adress till portalen');
      window.location.href = url;
    } catch {
      setFel(true);
      setOppnar(false);
    }
  };

  return { oppna, oppnar, fel };
}
