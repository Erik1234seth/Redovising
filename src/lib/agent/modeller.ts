/**
 * Modellerna som medarbetaren kan köra på. Terra är standard för allt
 * (mejl, sms, morgonrundan och nya chattar); i chatten går det att byta
 * modell och hur mycket den ska tänka. Filen har inga serverberoenden, så
 * att chattsidan kan visa samma lista.
 *
 * Pris per miljon tokens (developers.openai.com/api/docs/pricing, 2026-11-30).
 * `indata` är det som inte kom från cachen och räknas som cacheskrivning
 * (30 min), det dyraste det kan vara.
 */

export const MODELLER = {
  'gpt-6.1-terra': { namn: 'GPT-6.1 Terra', text: 'Standard. Snabb och billig', pris: { indata: 1.25, cache: 0.05, utdata: 5 } },
  'gpt-6.2-sol': { namn: 'GPT-6.2 Sol', text: 'Skarpare, ungefär dubbla priset', pris: { indata: 2.5, cache: 0.1, utdata: 10 } },
  'gpt-6.2-astra': { namn: 'GPT-6.2 Astra', text: 'Starkast, åtta gånger priset', pris: { indata: 10, cache: 0.4, utdata: 40 } },
} as const;

export type Modell = keyof typeof MODELLER;

export const TANKANDE = {
  low: { namn: 'Snabb', text: 'Svarar direkt' },
  medium: { namn: 'Normal', text: 'Standard' },
  high: { namn: 'Grundlig', text: 'Tänker längre' },
  xhigh: { namn: 'Extra grundlig', text: 'För de svåraste frågorna' },
} as const;

export type Tankande = keyof typeof TANKANDE;

export const STANDARD_MODELL: Modell = 'gpt-6.1-terra';
export const STANDARD_TANKANDE: Tankande = 'medium';

export const arModell = (m: unknown): m is Modell => typeof m === 'string' && m in MODELLER;
export const arTankande = (t: unknown): t is Tankande => typeof t === 'string' && t in TANKANDE;

/** Modellen och tänkandet ett jobb körs med. Bara chatten väljer; allt annat kör standard. */
export function jobbetsVal(jobb: { refs?: { modell?: string; tankande?: string }[] | null }): { modell: Modell; tankande: Tankande } {
  const ref = [...(jobb.refs ?? [])].reverse().find((r) => r.modell || r.tankande);
  return {
    modell: arModell(ref?.modell) ? ref.modell : STANDARD_MODELL,
    tankande: arTankande(ref?.tankande) ? ref.tankande : STANDARD_TANKANDE,
  };
}
