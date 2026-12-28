/**
 * Varumärkets färger. Det enda stället de står på: komponenterna, PDF:erna
 * och Tailwind (klasserna bg-brand-navy, text-brand-blue …) läser härifrån.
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
  /** Fel och knappar som tar bort något. */
  error: '#b42318',
} as const;
