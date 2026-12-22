'use client';

import { useCallback, useEffect, useState } from 'react';
import Fragevy from '@/components/Fragevy';
import type { KundensFraga } from '@/lib/kundfragor/typer';

/**
 * Kundens frågesida för byrån, i rutan "Visa som kunden" (../_forhandsvisning).
 * Den går att klicka igenom hela vägen, men inget svar sparas och inga filer
 * laddas upp. Länkarna ut från sidan är avstängda.
 */

const sparaInget = async () => {};
const laddaInteUpp = async (_: string, filer: File[]) => filer.map((f) => f.name);

export default function Forhandsvisning() {
  const [userId, setUserId] = useState('');
  const [fragor, setFragor] = useState<KundensFraga[] | null>(null);
  const [fel, setFel] = useState('');

  const ladda = useCallback(async () => {
    setFel('');
    const id = new URLSearchParams(window.location.search).get('userId') ?? '';
    setUserId(id);
    try {
      const res = await fetch(`/api/admin/kundfragor?userId=${encodeURIComponent(id)}&visa=kund`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFragor(json.fragor);
    } catch (err) {
      setFel(err instanceof Error && err.message ? err.message : 'Frågorna gick inte att hämta.');
    }
  }, []);
  useEffect(() => { ladda(); }, [ladda]);
  // Fokus ligger här inne, så Esc skickas vidare till rutan. Är en bild förstorad stänger Esc bara den.
  useEffect(() => {
    const tangent = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) window.parent.postMessage('stang-forhandsvisning', window.location.origin);
    };
    window.addEventListener('keydown', tangent, true);
    return () => window.removeEventListener('keydown', tangent, true);
  }, []);

  const hamtaPdf = useCallback(async (id: string) => {
    const res = await fetch(`/api/admin/kundfragor?userId=${encodeURIComponent(userId)}&fil=${id}`);
    const json = await res.json();
    if (!res.ok || !json.bilder?.length) throw new Error(json.error ?? 'Inga sidor');
    return json.bilder as string[];
  }, [userId]);

  return (
    <div onClickCapture={(e) => { const a = (e.target as HTMLElement).closest('a'); if (a && a.target !== '_blank') { e.preventDefault(); e.stopPropagation(); } }}>
      <Fragevy fragor={fragor} fel={fel} onForsokIgen={ladda} sparaSvar={sparaInget} laddaUpp={laddaInteUpp} hamtaPdf={hamtaPdf} gast />
    </div>
  );
}
