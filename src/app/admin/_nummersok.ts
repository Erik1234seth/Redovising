'use client';

import { useEffect, useState } from 'react';
import { soknummer, type Nummertraff } from '@/lib/nummersok';

const tom: Nummertraff[] = [];

/** Samma uppslag för kundlistor och mottagare. Visa aldrig föregående
 * nummers träffar medan nästa svar är på väg. */
export function useNummersok(sok: string) {
  const nr = soknummer(sok);
  const [svar, setSvar] = useState<{ nr: string; traffar: Nummertraff[]; fel?: string } | null>(null);
  useEffect(() => {
    setSvar(null);
    if (!nr) return;
    const av = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/people/nummer', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nummer: nr }), signal: av.signal,
        });
        if (!res.ok) throw new Error();
        const { traffar } = await res.json();
        if (!av.signal.aborted) setSvar({ nr, traffar });
      } catch {
        if (!av.signal.aborted) setSvar({ nr, traffar: tom, fel: 'Kunde inte söka på numret.' });
      }
    }, 220);
    return () => { clearTimeout(timer); av.abort(); };
  }, [nr]);

  const aktuellt = nr && svar?.nr === nr ? svar : null;
  const traffar = aktuellt?.traffar ?? tom;
  const status = nr && !aktuellt ? 'Söker på numret…' : aktuellt?.fel;
  return { nr, traffar, status };
}

export function harTraff(profilIds: string[], traffar: Nummertraff[]) {
  return traffar.some((t) => profilIds.includes(t.id));
}
