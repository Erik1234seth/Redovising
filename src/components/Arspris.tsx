// Priset medan bara årsbetalning gäller (se lib/arsbetalning.ts). Annonserna
// säger 399 kr/mån, så den siffran står stort — men det ska inte gå att missa
// att man betalar för hela året på en gång. Därför sitter "Betalas årsvis" som
// en etikett ovanför siffran och årssumman i en egen ruta direkt under.
//
// Används på mörk bakgrund (korten på startsidan, /skaffa, betalsidan, popupen).

import { ARSBETALNING_TEXT } from '@/lib/arsbetalning';

export function Arspris({
  manad,
  ar,
  accent,
  kompakt = false,
}: {
  manad: number;
  ar: number;
  /** Färgen på "kr/mån" och etiketten, så rutan följer kortets egen stil. */
  accent: string;
  /** Popupen har ont om höjd — mindre luft runt rutan. */
  kompakt?: boolean;
}) {
  const tolvGanger = ar === manad * 12;

  return (
    <div>
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider"
        style={{ backgroundColor: `${accent}26`, color: accent, border: `1px solid ${accent}55` }}
      >
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        Betalas årsvis
      </span>

      <div className={`flex items-end gap-2 ${kompakt ? 'mt-3' : 'mt-4'}`}>
        <span className="text-5xl sm:text-6xl font-extrabold leading-none text-white">{manad}</span>
        <div className="mb-1">
          <p className="text-base font-semibold leading-none" style={{ color: accent }}>kr/mån</p>
          <p className="text-xs text-white/40 mt-1">exkl. moms</p>
        </div>
      </div>

      <div
        className={`rounded-xl px-4 ${kompakt ? 'py-2.5 mt-3' : 'py-3 mt-4'}`}
        style={{ backgroundColor: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.18)' }}
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-white">Du betalar för hela året</span>
          <span className="text-lg font-extrabold text-white whitespace-nowrap">
            {ar.toLocaleString('sv')} kr
          </span>
        </div>
        <p className="text-xs text-white/55 mt-0.5">
          {tolvGanger ? `12 månader × ${manad} kr, ` : ''}en faktura per år – inte per månad
        </p>
      </div>

      <p className={`flex items-start gap-2 text-sm font-semibold text-white ${kompakt ? 'mt-2.5' : 'mt-3'}`}>
        <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke={accent} strokeWidth={2.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span>
          {ARSBETALNING_TEXT}{' '}
          <span className="font-normal text-white/60">Det går inte att betala månadsvis.</span>
        </span>
      </p>
    </div>
  );
}
