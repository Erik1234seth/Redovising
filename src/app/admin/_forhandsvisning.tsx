'use client';

import { useEffect, useState } from 'react';

/** Mejlet och frågesidan som kunden får dem, innan byrån trycker Skicka. Inget skickas eller sparas. */
export function Forhandsvisning({ userId, onStang, bokslut = false }: { userId: string; onStang: () => void; /** Frågorna inför bokslutet i stället för dem om kvittona. */ bokslut?: boolean }) {
  const [mejl, setMejl] = useState<{ till: string; subject: string; html: string } | null>(null);
  const [fel, setFel] = useState('');
  const [flik, setFlik] = useState<'mejl' | 'fragor'>('fragor');
  const [mobil, setMobil] = useState(true);

  useEffect(() => {
    fetch(`/api/admin/${bokslut ? 'bokslutsfragor' : 'kundfragor'}?userId=${encodeURIComponent(userId)}&visa=kund`)
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setMejl(d.mejl); })
      .catch((err) => setFel(err instanceof Error && err.message ? err.message : 'Förhandsvisningen gick inte att hämta.'));
  }, [userId, bokslut]);
  useEffect(() => {
    const tangent = (e: KeyboardEvent) => { if (e.key === 'Escape') onStang(); };
    const inifran = (e: MessageEvent) => { if (e.origin === window.location.origin && e.data === 'stang-forhandsvisning') onStang(); };
    const fore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', tangent);
    window.addEventListener('message', inifran);
    return () => { document.body.style.overflow = fore; window.removeEventListener('keydown', tangent); window.removeEventListener('message', inifran); };
  }, [onStang]);

  const val = (namn: string, pa: boolean, gor: () => void) => (
    <button type="button" aria-pressed={pa} onClick={gor} className={`px-3 py-1.5 text-xs font-medium rounded-md ${pa ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{namn}</button>
  );
  const ram = `bg-white w-full h-full ${mobil ? 'max-w-[390px] max-h-[844px] rounded-2xl' : 'max-w-[1200px] rounded-lg'} overflow-hidden border border-slate-300 shadow-sm flex flex-col`;

  return (
    <div role="dialog" aria-modal="true" aria-label="Visa som kunden" className="fixed inset-0 z-50 !m-0 bg-slate-200 flex flex-col">
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5">{val('Frågorna', flik === 'fragor', () => setFlik('fragor'))}{val('Mejlet', flik === 'mejl', () => setFlik('mejl'))}</div>
        <div className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5">{val('Mobil', mobil, () => setMobil(true))}{val('Dator', !mobil, () => setMobil(false))}</div>
        <span className="hidden sm:block text-xs text-slate-500">Inget skickas eller sparas</span>
        <button type="button" autoFocus onClick={onStang} className="ml-auto bg-white border border-slate-300 hover:border-slate-400 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-lg">Stäng</button>
      </div>
      <div className="flex-1 min-h-0 flex justify-center items-start p-3 sm:p-5">
        {flik === 'fragor' ? (
          <div className={ram}><iframe title="Kundens frågesida" src={`/admin/forhandsvisning${bokslut ? '/bokslut' : ''}?userId=${encodeURIComponent(userId)}`} className="w-full flex-1" /></div>
        ) : fel ? <p className="text-sm text-orange-700">{fel}</p> : mejl && (
          <div className={ram}>
            <div className="px-4 py-3 border-b border-slate-200">
              <p className="text-sm font-semibold text-slate-900">{mejl.subject}</p>
              <p className="text-xs text-slate-500 truncate">Till {mejl.till}</p>
            </div>
            {/* Utan rättigheter: länkarna i mejlet går inte att trycka på här */}
            <iframe title="Mejlet" sandbox="" srcDoc={mejl.html} className="w-full flex-1" />
          </div>
        )}
      </div>
    </div>
  );
}
