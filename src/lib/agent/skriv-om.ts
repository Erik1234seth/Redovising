import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizePhone } from '@/lib/sms/phone';
import { drivNu, laggJobb, startaNu } from './ko';

/** Så länge väntar vi på det nya utkastet. Routen får köra i 300 sekunder. */
const MAX_MS = 270_000;

/**
 * Skriv om i inkorgen: AI-medarbetaren skriver ett nytt utkast i stället för
 * det som väntar, med prompten och anteckningarna som de är nu. Körs direkt,
 * utan att vänta på kön. Kastar om det inte blev något nytt utkast, och då
 * ligger det gamla kvar.
 */
export async function skrivOmUtkast(
  supabase: SupabaseClient,
  { id, kanal, personKey, userId }: { id: string; kanal: 'mejl' | 'sms'; personKey: string | null; userId: string | null },
): Promise<void> {
  const mejl = kanal === 'mejl';
  const { data, error } = mejl
    ? await supabase.from('mejl_utkast').select('till:till_email, text, amne, svarPa:svar_pa_message_id').eq('id', id).eq('status', 'draft').maybeSingle()
    : await supabase.from('sms_messages').select('till:phone, text:body').eq('id', id).eq('status', 'draft').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Utkastet är redan skickat eller slängt');
  const u = data as { till: string; text: string; amne?: string | null; svarPa?: string | null };
  const till = mejl ? u.till.trim().toLowerCase() : normalizePhone(u.till) ?? u.till;

  const uppdrag = [
    `Uppdrag: SKRIV OM ett väntande ${mejl ? 'mejlutkast' : 'sms-utkast'} till ${till}. Erik eller pappa tryckte Skriv om i inkorgen, för att de inte var nöjda med det. Instruktionerna och anteckningarna kan ha ändrats sedan utkastet skrevs.`,
    `Läs personen med kund och konversationen, och skriv sedan utkastet från början enligt instruktionerna för mejl och sms till kunder. Syftet är detsamma som i det gamla utkastet, men utgå inte från hur det är formulerat.`,
    mejl
      ? `Spara det med skriv_mejl till ${till} med ersatt: true${u.svarPa ? ` och svar_pa_message_id ${u.svarPa}` : u.amne ? ` och ämnet "${u.amne}"` : ''}.`
      : `Spara det med skriv_sms till ${till}. Det gamla utkastet tas bort av systemet.`,
    'Gör inget annat: ändra inga ärenden, anteckningar eller underlag. Spara alltid ett nytt utkast.',
    `Det gamla utkastet:\n"""\n${u.text}\n"""`,
  ].join('\n\n');

  const start = Date.now();
  const jobbId = await laggJobb({ typ: 'manuell', personKey, userId, ref: { typ: 'text', text: uppdrag } });
  if (!jobbId) throw new Error('Kunde inte starta AI:n');
  const jobb = await startaNu(jobbId);
  if (!jobb) throw new Error('Kunde inte starta AI:n');
  await drivNu(jobb, start + MAX_MS);

  // Det nya utkastet är det senaste till samma mottagare som skrevs under körningen
  const { data: klart } = await supabase.from('agent_jobb').select('status, fel, sammanfattning').eq('id', jobbId).single();
  const fran = new Date(start - 5000).toISOString();
  const { data: nytt } = mejl
    ? await supabase.from('mejl_utkast').select('id').eq('till_email', till).eq('kalla', 'agent').eq('status', 'draft').neq('id', id).gte('created_at', fran).limit(1).maybeSingle()
    : await supabase.from('sms_messages').select('id').eq('phone', till).eq('kind', 'agent').eq('status', 'draft').neq('id', id).gte('created_at', fran).limit(1).maybeSingle();
  if (!nytt) {
    if (klart?.status === 'fel') throw new Error(`AI:n kunde inte skriva om: ${klart.fel}`);
    if (klart?.status === 'kor') throw new Error('AI:n är inte klar än. Det nya utkastet kommer i inkorgen om en stund.');
    throw new Error(`AI:n skrev inget nytt utkast. ${klart?.sammanfattning ?? ''}`.trim());
  }
  // Mejlutkast ersätts av databasen (ett-mejlutkast-per-konversation.sql), sms gör vi här
  if (!mejl) await supabase.from('sms_messages').update({ status: 'discarded' }).eq('id', id).eq('status', 'draft');
}
