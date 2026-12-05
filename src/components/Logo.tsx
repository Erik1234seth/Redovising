/**
 * På hemsidan är loggan bara ordmärket "Enkla Bokslut" (se Wordmark nedan).
 * Favikonen och appikonerna är sedan 2026-12-05 EB-loggan (favicon.ico,
 * favicon-eb.png, apple-touch-icon.png, android-chrome-192x192.png), gjord
 * från Eriks PNG; E-märket nedan används inte längre där.
 *
 * E-märket: ett E vars tre armar är raderna i en kassabok.
 * Mittenraden har en egen, ljusare färg — den lilla färgdetaljen i märket.
 *
 * Samma form finns som fil i public/ (logga.svg, logga-bla.svg,
 * loggautantext.svg, bimi-logo.svg). Ändras formen här ska
 * filerna följa med.
 */

export const BRAND = {
  navy: '#0a233d',
  navyDeep: '#061a2e',
  /** Knappfärgen på mörk botten (Kom igång i menyn och heron). */
  accent: '#71a3f2',
  /** Tunn linje mot mörk botten, t.ex. under menyn. */
  navyLine: '#213a54',
  blue: '#2a72b5',
  sky: '#9cc9ec',
  skySurface: '#ecf3fc',
  green: '#1d7a55',
  mintSurface: '#e6f3ec',
} as const;

/**
 * E:t i en 24×24-ruta. Stam + övre och nedre arm i en path; mittenarmen står
 * fri från stammen, som en inskjuten rad.
 */
export function LogoGlyph({ color, accent }: { color: string; accent: string }) {
  return (
    <>
      <path d="M7.6 5h8.8a.8.8 0 0 1 .8.8v1.6a.8.8 0 0 1-.8.8H10v7.6h6.4a.8.8 0 0 1 .8.8v1.6a.8.8 0 0 1-.8.8H7.6a.8.8 0 0 1-.8-.8V5.8a.8.8 0 0 1 .8-.8z" fill={color} />
      <rect x="10.6" y="10.4" width="5" height="3.2" rx="0.8" fill={accent} />
    </>
  );
}

/** Ordmärket som är hemsidans logga: tätt satt, fet stil. */
export function Wordmark({ className, color = '#ffffff' }: { className?: string; color?: string }) {
  return (
    <span className={`font-extrabold tracking-[-0.045em] leading-none select-none ${className ?? ''}`} style={{ color }}>
      Enkla Bokslut
    </span>
  );
}

/**
 * Bara märket. `onDark` för mörk bakgrund (vit ruta, marinblått E),
 * annars marinblå ruta med vitt E.
 */
export function LogoMark({ size = 40, onDark = false, className }: { size?: number; onDark?: boolean; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect width="24" height="24" rx="5.5" fill={onDark ? '#ffffff' : BRAND.navy} />
      <LogoGlyph color={onDark ? BRAND.navy : '#ffffff'} accent={onDark ? BRAND.blue : BRAND.sky} />
    </svg>
  );
}
