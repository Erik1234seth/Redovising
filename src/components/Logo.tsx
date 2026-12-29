import { BRAND } from '@/lib/brand';

/**
 * På hemsidan är loggan bara ordmärket "Enkla Bokslut" (se Wordmark nedan).
 * Favikonen och appikonerna är sedan 2026-12-05 EB-loggan (favicon.ico,
 * favicon-eb.png, apple-touch-icon.png, android-chrome-192x192.png), gjord
 * från Eriks PNG. Det äldre E-märket finns som fil i public/ (logga.svg,
 * logga-bla.svg, loggautantext.svg, bimi-logo.svg).
 */

export { BRAND };

/** Ordmärket som är hemsidans logga: tätt satt, fet stil. */
export function Wordmark({ className, color = '#ffffff' }: { className?: string; color?: string }) {
  return (
    <span className={`font-extrabold tracking-[-0.045em] leading-none select-none ${className ?? ''}`} style={{ color }}>
      Enkla Bokslut
    </span>
  );
}
