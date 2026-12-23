import type { SupabaseClient } from '@supabase/supabase-js';
import { FLODESPROMPTER, laddaRegelverk, promptIKoden, type Flodesprompt } from '@regelverk/las';

/**
 * Flödes prompter, som de ändras med knappen Prompt på Flöde-sidan. Varje
 * sparning är en ny rad i `ai_prompt` och den senaste gäller, så tidigare
 * versioner går att ta fram igen. Har en prompt aldrig ändrats gäller filen i
 * regelverk/. AI:n får dem via regelverk/las.ts.
 */

/** `version` är raden i ai_prompt, eller null när texten kommer från filen. */
export interface Promptversion { version: number | null; at: string | null; text: string }
/** Versionerna nyast först. Den första gäller, den sista är den ursprungliga i filen. */
export interface PromptMedVersioner { del: Flodesprompt; versioner: Promptversion[] }

const ANTAL_VERSIONER = 15;

export async function hamtaFlodesprompter(supabase: SupabaseClient): Promise<PromptMedVersioner[]> {
  await laddaRegelverk(supabase);
  return Promise.all(FLODESPROMPTER.map(async (del) => {
    const { data, error } = await supabase.from('ai_prompt').select('id, text, created_at')
      .eq('del', del).order('id', { ascending: false }).limit(ANTAL_VERSIONER);
    if (error) throw new Error(`Kunde inte läsa prompten: ${error.message}`);
    return {
      del,
      versioner: [
        ...data.map((r) => ({ version: Number(r.id), at: r.created_at as string, text: r.text as string })),
        { version: null, at: null, text: promptIKoden(del) },
      ],
    };
  }));
}
