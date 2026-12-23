/**
 * Hur fort Flöde ska få svaret från OpenAI. Utan fönster kommer det på några
 * minuter till fullpris. Med 2 eller 8 timmar får OpenAI köra när det finns
 * plats, och tokens blir billigare (developers.openai.com/api/docs/pricing,
 * 2026-12-23). Tiden är ett mål, ingen garanti. Bara GPT; Claude går alltid som
 * batch. Filen har inga serverberoenden, så att Flöde visar samma val.
 */
export const FONSTER = {
  '2h': { namn: '2 timmar', timmar: 2, rabatt: 0.3 },
  '8h': { namn: '8 timmar', timmar: 8, rabatt: 0.4 },
} as const;

export type Fonster = keyof typeof FONSTER;

export const arFonster = (f: unknown): f is Fonster => typeof f === 'string' && Object.hasOwn(FONSTER, f);

/** Fönstret som en väntande del skickades med, och när. Sparas i usage på raden i kontering_prov. */
export function fonstretI(usage: Record<string, unknown> | null | undefined): { fonster: Fonster; skickad_at: string } | null {
  return arFonster(usage?.fonster) && typeof usage?.skickad_at === 'string' ? { fonster: usage.fonster, skickad_at: usage.skickad_at } : null;
}
