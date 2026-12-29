'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { BRAND, Wordmark } from '@/components/Logo';

/** Delarna som kundens frågesidor har gemensamt: Fragevy och Bokslutsvy. */

export const primar = 'w-full sm:w-auto rounded-xl px-7 py-3.5 text-[16px] font-bold text-white disabled:opacity-40 hover:opacity-90 transition';
export const falt = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-[16px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2a72b5]';

export function Filval({ filer, setFiler, accept = 'image/*,application/pdf' }: { filer: File[]; setFiler: (f: File[]) => void; accept?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input ref={ref} type="file" multiple accept={accept} className="hidden"
        onChange={(e) => { setFiler([...filer, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
      <button type="button" onClick={() => ref.current?.click()}
        className="w-full rounded-xl border-2 border-dashed border-slate-300 bg-white px-5 py-6 text-[16px] font-semibold text-slate-800 hover:border-slate-400">
        {filer.length ? 'Lägg till en till' : 'Ta ett foto eller välj en fil'}
      </button>
      {filer.map((f, i) => (
        <div key={`${f.name}${i}`} className="mt-2 flex items-center justify-between gap-3 text-sm text-slate-700">
          <span className="truncate">{f.name}</span>
          <button type="button" onClick={() => setFiler(filer.filter((_, x) => x !== i))} className="shrink-0 py-1 text-slate-500 underline hover:text-slate-900">Ta bort</button>
        </div>
      ))}
    </div>
  );
}

/** Ett svarsalternativ. Det man tryckte på står kvar markerat medan svaret sparas. */
export function Valknapp({ pa, sparar, onClick, children }: { pa: boolean; sparar: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" disabled={sparar} aria-pressed={pa} onClick={onClick}
      className={`w-full flex items-center gap-3.5 text-left rounded-xl border px-4 py-4 text-[16px] leading-snug font-medium transition ${
        pa ? 'border-[#2a72b5] bg-[#ecf3fc] text-[#0a233d]' : `border-slate-300 bg-white text-slate-900 hover:border-[#2a72b5] ${sparar ? 'opacity-50' : ''}`}`}>
      <span className={`w-[22px] h-[22px] shrink-0 rounded-full border-2 flex items-center justify-center ${pa ? 'border-[#2a72b5] bg-[#2a72b5]' : 'border-slate-300'}`} aria-hidden="true">
        {pa && <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>}
      </span>
      {children}
    </button>
  );
}

/** Utvägarna, som "Jag vet inte". Lugnare än alternativen, så att de inte läses som ett av dem. */
export function Lugnknapp({ pa, sparar, onClick, children }: { pa: boolean; sparar: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" disabled={sparar} aria-pressed={pa} onClick={onClick}
      className={`rounded-lg px-3.5 py-2.5 text-[15px] font-semibold transition disabled:opacity-50 ${pa ? 'bg-[#ecf3fc] text-[#0a233d]' : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'}`}>{children}</button>
  );
}

/** Sidhuvudet med hur långt kunden kommit, och innehållet när det är hämtat. */
export function Frageram({ gast, nr, antal, fel, onForsokIgen, laddar, children }: {
  /** Kunden kom via länken i mejlet och är inte inloggad: inga vägar in i resten av appen. */
  gast?: boolean; nr: number; antal: number; fel?: string; onForsokIgen?: () => void; laddar: boolean; children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh flex flex-col bg-slate-50">
      <header className="shrink-0" style={{ backgroundColor: BRAND.navy }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          {gast ? <Wordmark className="text-[19px]" /> : <Link href="/" aria-label="Till startsidan"><Wordmark className="text-[19px]" /></Link>}
          {nr < antal && <span className="text-sm font-medium text-white/80 tabular-nums">Fråga {nr + 1} av {antal}</span>}
        </div>
        {antal > 0 && (
          <div className="h-1" style={{ backgroundColor: BRAND.navyLine }}>
            <div className="h-full transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(Math.min(nr, antal) / antal) * 100}%`, backgroundColor: BRAND.accent }} />
          </div>
        )}
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {fel ? (
          <div className="max-w-xl mx-auto text-center py-10">
            <p className="text-slate-700">{fel}</p>
            <button onClick={onForsokIgen} className="mt-4 rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800">Försök igen</button>
          </div>
        ) : laddar ? (
          <div className="flex justify-center py-20"><div className="w-6 h-6 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" /></div>
        ) : children}
      </main>
    </div>
  );
}

export function Slut({ rubrik, text, knapp, klar, gast, children }: { klar?: boolean; gast?: boolean; rubrik: string; text: string; knapp?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="max-w-xl mx-auto text-center py-8 sm:py-14">
      {klar && (
        <span className="mx-auto mb-5 w-14 h-14 rounded-full flex items-center justify-center" style={{ backgroundColor: BRAND.mintSurface }} aria-hidden="true">
          <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke={BRAND.green} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>
        </span>
      )}
      <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-[-0.02em] text-balance" style={{ color: BRAND.navy }}>{rubrik}</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-slate-600">{text}</p>
      {knapp && <div className="mt-6">{knapp}</div>}
      {children}
      {gast ? klar && <p className="mt-8 text-[15px] text-slate-600">Du kan stänga sidan nu.</p> : (
        <Link href="/" className={`inline-block mt-8 text-[15px] font-semibold ${klar ? 'rounded-xl px-7 py-3.5 text-white hover:opacity-90' : 'text-slate-600 hover:text-slate-900'}`} style={klar ? { backgroundColor: BRAND.navy } : undefined}>Till startsidan</Link>
      )}
    </div>
  );
}
