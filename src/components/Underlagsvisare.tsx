'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase';
import type { Fragefil } from '@/lib/kundfragor/typer';

/**
 * Kvitton och fakturor på kundens frågesida. Ett papper i taget ligger stort,
 * i sina egna proportioner; finns fler filer eller sidor väljs de i raden
 * under. Det är kundens egen fil som visas. PDF:er visas som bilder, eftersom
 * mobilen inte visar en PDF i en ruta, med en länk till själva filen. Det som
 * inte går att visa som bild är bara en länk.
 * Ett tryck öppnar papperet i helskärm, ett till förstorar där man trycker.
 */

/** Hämtade PDF:er, så att de inte ritas om när kunden går fram och tillbaka. */
const cache = new Map<string, Promise<string[]>>();

async function kundensPdf(id: string): Promise<string[]> {
  const { data } = await createClient().auth.getSession();
  const res = await fetch(`/api/fragor/fil?id=${id}`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
  const json = await res.json();
  if (!res.ok || !json.bilder?.length) throw new Error(json.error ?? 'Inga sidor');
  return json.bilder as string[];
}

function pdfSidor(id: string, hamta: (id: string) => Promise<string[]>): Promise<string[]> {
  const finns = cache.get(id);
  if (finns) return finns;
  const p = hamta(id);
  cache.set(id, p);
  p.catch(() => cache.delete(id));
  return p;
}

interface Sida { nyckel: string; fil: Fragefil; nr: number; av: number; /** Null medan den hämtas eller när den inte går att visa. */ src: string | null; /** Till miniatyren. */ mini: string | null; trasig: boolean }

function useSidor(filer: Fragefil[], hamtaPdf: (id: string) => Promise<string[]>): [Sida[], (filId: string) => void] {
  const [pdf, setPdf] = useState<Record<string, string[] | 'fel'>>({});
  const [trasiga, setTrasiga] = useState<Set<string>>(new Set());
  const ids = filer.filter((f) => f.typ === 'pdf').map((f) => f.id).join(',');
  useEffect(() => {
    let av = false;
    for (const id of ids ? ids.split(',') : []) {
      pdfSidor(id, hamtaPdf).then((b) => { if (!av) setPdf((p) => ({ ...p, [id]: b })); }, () => { if (!av) setPdf((p) => ({ ...p, [id]: 'fel' })); });
    }
    return () => { av = true; };
  }, [ids, hamtaPdf]);
  const sidor = filer.flatMap((fil): Sida[] => {
    const en = (src: string | null, trasig: boolean) => [{ nyckel: fil.id, fil, nr: 1, av: 1, src, mini: src && (fil.mini ?? src), trasig }];
    if (fil.typ === 'bild') return en(fil.url, !fil.url || trasiga.has(fil.id));
    if (fil.typ === 'annan') return en(null, true);
    const b = pdf[fil.id];
    if (!b) return en(null, false);
    if (b === 'fel') return en(null, true);
    return b.map((src, i) => ({ nyckel: `${fil.id}-${i}`, fil, nr: i + 1, av: b.length, src, mini: src, trasig: false }));
  });
  return [sidor, useCallback((id: string) => setTrasiga((t) => new Set(t).add(id)), [])];
}

const Snurra = () => <span className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />;

export default function Underlagsvisare({ filer, underlagId, onUnderlag, hamtaPdf = kundensPdf }: {
  filer: Fragefil[];
  /** Köpet som är valt i listan: dess underlag visas. */
  underlagId: string | null;
  onUnderlag: (id: string) => void;
  /** PDF:ens sidor som bilder. Byråns förhandsvisning hämtar dem utan kundens inloggning. */
  hamtaPdf?: (id: string) => Promise<string[]>;
}) {
  const [sidor, trasig] = useSidor(filer, hamtaPdf);
  const [vald, setVald] = useState<string | null>(null);
  const [stor, setStor] = useState(false);
  const stang = useCallback(() => setStor(false), []);

  // Väljs ett annat köp i listan byts papperet till dess första sida, men inte
  // när bytet kom av att man tryckte på en miniatyr här
  const harifran = useRef<string | null>(null);
  useEffect(() => { if (harifran.current !== underlagId) setVald(null); harifran.current = null; }, [underlagId]);
  const deras = sidor.filter((s) => !underlagId || s.fil.underlagId === underlagId);
  const visad = sidor.find((s) => s.nyckel === vald) ?? deras[0] ?? sidor[0];
  if (!visad) return null;
  const visbara = sidor.filter((s): s is Sida & { src: string } => !!s.src && !s.trasig);

  return (
    <div>
      <div className={`relative rounded-2xl bg-[#e4ebf3] overflow-hidden ${visad.trasig ? 'h-40' : 'h-60 sm:h-80 lg:h-[64vh]'}`}>
        {visad.trasig ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-[15px] text-slate-700 break-all">{visad.fil.namn}</p>
            {visad.fil.url && <a href={visad.fil.url} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-5 py-2.5 text-[15px] font-semibold text-[#0a233d]">Öppna filen</a>}
          </div>
        ) : !visad.src ? <div className="h-full flex items-center justify-center"><Snurra /></div> : (
          <button type="button" onClick={() => setStor(true)} aria-label="Visa underlaget i helskärm"
            className="group w-full h-full flex items-center justify-center p-3 sm:p-5 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2a72b5] rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={visad.nyckel} src={visad.src} alt="" onError={() => trasig(visad.fil.id)} className="max-w-full max-h-full rounded-[3px] bg-white shadow-[0_6px_22px_rgba(10,35,61,0.18)]" />
            <span className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-[#0a233d] text-white text-[13px] font-semibold pl-2.5 pr-3.5 py-1.5">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5M11 8.5v5M8.5 11h5" /></svg>
              Förstora
            </span>
          </button>
        )}
      </div>

      {visad.fil.typ === 'pdf' && !visad.trasig && visad.fil.url && (
        <a href={visad.fil.url} target="_blank" rel="noreferrer" className="mt-2 inline-block py-1 text-[15px] font-semibold text-[#2a72b5] hover:underline">Öppna PDF:en</a>
      )}

      {sidor.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto p-1 -mx-1 [scrollbar-width:thin] [scrollbar-color:#c3cedb_transparent]" role="group" aria-label="Välj kvitto eller sida">
          {sidor.map((s, i) => (
            <button key={s.nyckel} type="button" aria-pressed={s === visad} aria-label={s.av > 1 ? `${s.fil.namn}, sida ${s.nr}` : `Underlag ${i + 1}`}
              onClick={() => { setVald(s.nyckel); if (s.fil.underlagId !== underlagId) { harifran.current = s.fil.underlagId; onUnderlag(s.fil.underlagId); } }}
              ref={(el) => { if (el && s === visad) el.parentElement!.scrollLeft = Math.max(0, el.offsetLeft - el.parentElement!.offsetLeft - 80); }}
              className={`shrink-0 w-12 h-16 rounded-md overflow-hidden bg-white flex items-center justify-center ring-offset-2 ring-offset-slate-50 transition ${s === visad ? 'ring-2 ring-[#2a72b5]' : 'ring-1 ring-slate-300 hover:ring-slate-400'}`}>
              {s.mini && !s.trasig
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={s.mini} alt="" className="w-full h-full object-cover object-top" />
                : s.trasig ? <span className="text-[11px] font-semibold text-slate-500">Fil</span> : <Snurra />}
            </button>
          ))}
        </div>
      )}
      {stor && visad.src && <Helskarm sidor={visbara} start={visad.nyckel} onStang={stang} />}
    </div>
  );
}

function Helskarm({ sidor, start, onStang }: { sidor: (Sida & { src: string })[]; start: string; onStang: () => void }) {
  const [nr, setNr] = useState(Math.max(0, sidor.findIndex((s) => s.nyckel === start)));
  const [zoom, setZoom] = useState(false);
  const yta = useRef<HTMLDivElement>(null);
  const bild = useRef<HTMLImageElement>(null);
  /** Punkten man tryckte på, som andel av bilden. Den hamnar mitt på skärmen efter förstoringen. */
  const punkt = useRef({ x: 0.5, y: 0 });
  const sida = sidor[nr];
  const ga = useCallback((steg: number) => { setZoom(false); setNr((n) => Math.min(sidor.length - 1, Math.max(0, n + steg))); }, [sidor.length]);

  useEffect(() => {
    const tangent = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStang();
      if (e.key === 'ArrowRight') ga(1);
      if (e.key === 'ArrowLeft') ga(-1);
    };
    document.addEventListener('keydown', tangent);
    const fore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', tangent); document.body.style.overflow = fore; };
  }, [onStang, ga]);

  useLayoutEffect(() => {
    const y = yta.current, b = bild.current;
    if (!y || !b || !zoom) return;
    y.scrollTo(b.offsetLeft + b.offsetWidth * punkt.current.x - y.clientWidth / 2, b.offsetTop + b.offsetHeight * punkt.current.y - y.clientHeight / 2);
  }, [zoom]);

  const knapp = 'rounded-lg px-4 py-2 text-[15px] font-semibold text-white hover:bg-white/10 disabled:opacity-30';
  return (
    <div role="dialog" aria-modal="true" aria-label="Underlaget i helskärm" className="fixed inset-0 z-50 bg-[#061a2e] flex flex-col">
      <div className="shrink-0 h-14 px-3 flex items-center justify-between gap-2">
        <button type="button" onClick={() => { punkt.current = { x: 0.5, y: 0.3 }; setZoom((z) => !z); }} className={knapp}>{zoom ? 'Förminska' : 'Förstora'}</button>
        <button type="button" autoFocus onClick={onStang} className="rounded-lg bg-white px-4 py-2 text-[15px] font-semibold text-[#0a233d]">Stäng</button>
      </div>
      <div ref={yta} className="relative flex-1 min-h-0 overflow-auto flex">
        {/* m-auto centrerar, och låter ändå hela bilden nås när den är större än skärmen */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={bild} src={sida.src} alt={`Underlaget${sidor.length > 1 ? `, ${nr + 1} av ${sidor.length}` : ''}`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            punkt.current = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
            setZoom((z) => !z);
          }}
          className={`m-auto shrink-0 bg-white ${zoom ? 'w-[230vw] sm:w-[min(1500px,170vw)] max-w-none cursor-zoom-out' : 'max-w-full max-h-full cursor-zoom-in'}`} />
      </div>
      {sidor.length > 1 && (
        <div className="shrink-0 h-14 px-3 flex items-center justify-between">
          <button type="button" onClick={() => ga(-1)} disabled={nr === 0} className={knapp}>Föregående</button>
          <span className="text-[15px] text-white/80 tabular-nums">{nr + 1} av {sidor.length}</span>
          <button type="button" onClick={() => ga(1)} disabled={nr === sidor.length - 1} className={knapp}>Nästa</button>
        </div>
      )}
    </div>
  );
}
