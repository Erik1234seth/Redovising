import fs from 'fs';
import path from 'path';
import { ARSBETALNING_PROMPT, baraArsbetalning } from '@/lib/arsbetalning';
import { SERVICE_INFO_UTAN_ARSBETALNING } from '@/lib/inmail/general-question-prompt';
import { loadKnowledge } from '@/lib/inmail/knowledge';
import { createServerClient } from '@/lib/supabase-server';

/**
 * AI-medarbetarens systemprompt, i tre delar: instruktionerna, fakta om
 * tjänsten och länkregistret. Skickas med när en session startar (./ko).
 *
 * Delarna ändras i inkorgen med Ändra prompt och ligger då i tabellen
 * ai_prompt. Har en del aldrig ändrats där gäller texten i koden
 * (instruktioner.md, general-question-prompt.ts, knowledge/). Är den ändrad
 * gör en ändring i koden ingen skillnad: ändra i inkorgen i stället.
 */

export const PROMPTDELAR = ['instruktioner', 'fakta', 'lankar'] as const;
export type Promptdel = (typeof PROMPTDELAR)[number];

/** `version` är raden i ai_prompt, eller null när texten kommer från koden. */
export interface PromptText { del: Promptdel; text: string; version: number | null; andrad: string | null }

function urKoden(del: Promptdel): string {
  if (del === 'instruktioner') return fs.readFileSync(path.join(process.cwd(), 'src/lib/agent/instruktioner.md'), 'utf8').replace(/\r/g, '').trim();
  if (del === 'lankar') return loadKnowledge().replace(/\r/g, '').trim();
  return SERVICE_INFO_UTAN_ARSBETALNING
    .replace(/^DEL 1 – OM ENKLA BOKSLUT\n\n/, '').replace(/^Du är Erik, kundassistent på Enkla Bokslut\. /m, '').trim();
}

export async function hamtaPrompten(): Promise<PromptText[]> {
  const supabase = createServerClient();
  return Promise.all(PROMPTDELAR.map(async (del): Promise<PromptText> => {
    const { data, error } = await supabase.from('ai_prompt').select('id, text, created_at')
      .eq('del', del).order('id', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(`Kunde inte läsa prompten: ${error.message}`);
    return data
      ? { del, text: data.text as string, version: Number(data.id), andrad: data.created_at as string }
      : { del, text: urKoden(del), version: null, andrad: null };
  }));
}

/** Prisregeln som gäller fram till ett datum. Styrs av @/lib/arsbetalning och försvinner av sig själv. */
export function tillfalligRegel(): string | null {
  return baraArsbetalning() ? `VIKTIGT om priset: ${ARSBETALNING_PROMPT} Texten om månadsabonnemang gäller bara befintliga månadskunder.` : null;
}

export async function agentensInstruktioner(): Promise<string> {
  const delar = Object.fromEntries((await hamtaPrompten()).map((p) => [p.del, p.text])) as Record<Promptdel, string>;
  return [
    delar.instruktioner,
    '# Om Enkla Bokslut (fakta om tjänsten, för svar till kunder)',
    delar.fakta,
    tillfalligRegel(),
    delar.lankar,
  ].filter(Boolean).join('\n\n');
}
