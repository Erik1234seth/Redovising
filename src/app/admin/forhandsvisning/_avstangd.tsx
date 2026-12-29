'use client';

import { useEffect } from 'react';

/** Kundens sida inne i rutan "Visa som kunden": länkarna ut är avstängda och Esc stänger rutan. */
export function Avstangd({ children }: { children: React.ReactNode }) {
  // Fokus ligger här inne, så Esc skickas vidare till rutan. Är en bild förstorad stänger Esc bara den.
  useEffect(() => {
    const tangent = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) window.parent.postMessage('stang-forhandsvisning', window.location.origin);
    };
    window.addEventListener('keydown', tangent, true);
    return () => window.removeEventListener('keydown', tangent, true);
  }, []);
  return (
    <div onClickCapture={(e) => { const a = (e.target as HTMLElement).closest('a'); if (a && a.target !== '_blank') { e.preventDefault(); e.stopPropagation(); } }}>{children}</div>
  );
}
