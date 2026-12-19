'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase';
import type { Fragefil as Fil } from '@/lib/kundfragor/typer';

/**
 * Kvittot eller fakturan på frågesidan. PDF:er visas som bilder, eftersom
 * mobilen inte visar en PDF i en ruta. Ett tryck öppnar den stort, och ett
 * till förstorar så att den går att läsa.
 */

/** Hämtade PDF:er, så att de inte ritas om när kunden går fram och tillbaka. */
const cache = new Map<string, Promise<string[]>>();

function pdfSidor(id: string): Promise<string[]> {
  const finns = cache.get(id);
  if (finns) return finns;
  const p = (async () => {
    const { data } = await createClient().auth.getSession();
    const res = await fetch(`/api/fragor/fil?id=${id}`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    return json.bilder as string[];
  })();
  cache.set(id, p);
  p.catch(() => cache.delete(id));
  return p;
}

function useSidor(fil: Fil): string[] | null | 'fel' {
  const [sidor, setSidor] = useState<string[] | null | 'fel'>(null);
  useEffect(() => {
    let av = false;
    setSidor(fil.typ === 'bild' ? (fil.url ? [fil.url] : 'fel') : fil.typ === 'annan' ? 'fel' : null);
    if (fil.typ === 'pdf') pdfSidor(fil.id).then((b) => { if (!av) setSidor(b.length ? b : 'fel'); }, () => { if (!av) setSidor('fel'); });
    return () => { av = true; };
  }, [fil.id, fil.typ, fil.url]);
  return sidor;
}

export default function Fragefil({ fil, liten }: { fil: Fil; /** En av flera, visas mindre. */ liten?: boolean }) {
  const sidor = useSidor(fil);
  const [stor, setStor] = useState(false);
  const [trasig, setTrasig] = useState(false);

  if (sidor === 'fel' || trasig) {
    return fil.url ? (
      <a href={fil.url} target="_blank" rel="noreferrer"
        className="flex items-center justify-center text-center rounded-xl border border-slate-200 bg-white px-4 py-6 text-sm font-semibold text-slate-700 hover:bg-slate-50 break-all">
        Öppna {fil.namn}
      </a>
    ) : null;
  }
  const hojd = liten ? 'h-40' : 'h-52 sm:h-64 lg:h-[62vh]';
  return (
    <>
      <button type="button" onClick={() => sidor && setStor(true)} aria-label={`Visa ${fil.namn} i stor bild`}
        className={`relative block w-full ${hojd} rounded-xl border border-slate-200 bg-white overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2a72b5]`}>
        {sidor ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sidor[0]} alt="" onError={() => setTrasig(true)} className="w-full h-full object-contain" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center"><span className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" /></span>
        )}
        {sidor && (
          <span className="absolute bottom-2 right-2 rounded-full bg-[#0a233d]/85 text-white text-xs font-semibold px-3 py-1.5">
            {sidor.length > 1 ? `Visa alla ${sidor.length} sidor` : 'Förstora'}
          </span>
        )}
      </button>
      {stor && sidor && <Storbild sidor={sidor} onStang={() => setStor(false)} />}
    </>
  );
}

function Storbild({ sidor, onStang }: { sidor: string[]; onStang: () => void }) {
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onStang(); };
    document.addEventListener('keydown', esc);
    const fore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = fore; };
  }, [onStang]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Underlaget" className="fixed inset-0 z-50 bg-[#061a2e] flex flex-col">
      <div className="flex items-center justify-between gap-3 px-4 h-14 shrink-0">
        <button type="button" onClick={() => setZoom((z) => !z)} className="text-sm font-semibold text-white/80 hover:text-white py-2">{zoom ? 'Förminska' : 'Förstora'}</button>
        <button type="button" autoFocus onClick={onStang} className="text-sm font-semibold text-[#0a233d] bg-white rounded-lg px-4 py-2">Stäng</button>
      </div>
      <div className="flex-1 overflow-auto p-2 sm:p-4">
        {sidor.map((s, i) => (
          // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
          <img key={i} src={s} alt={`Sida ${i + 1}`} onClick={() => setZoom((z) => !z)}
            className={`mx-auto mb-3 rounded bg-white ${zoom ? 'w-[220%] max-w-none sm:w-[1600px] cursor-zoom-out' : 'max-w-full sm:max-h-[82vh] cursor-zoom-in'}`} />
        ))}
      </div>
    </div>
  );
}
