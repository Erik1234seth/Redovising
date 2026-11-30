import type { SupabaseClient } from '@supabase/supabase-js';
import { reimportAfterDelete } from '@/lib/sie/import';
import { FLYTTAD_FOR_HAND } from './sortering';

/**
 * Ändringar av underlag som både adminpanelen och AI-medarbetaren gör.
 *
 * Medarbetaren gör dem aldrig själv: den lägger ett förslag i agent_forslag,
 * och utforForslag() körs först när någon tryckt Godkänn i /admin/medarbetare.
 */

const BUCKET = 'bokforing-underlag';

/**
 * Flyttar ett underlag mellan underlagen och övriga filer. Det gäller sedan
 * före AI-avläsningens bedömning.
 *
 * Blir filen en övrig fil tas det som lästs ut ur den bort — transaktionerna
 * med sina konteringar och verifikationerna AI:n skrev av — så att inget ur
 * den bokförs. Tillbaka bland underlagen läses den av på nytt i Flöde.
 */
export async function flyttaUnderlag(supabase: SupabaseClient, id: string, sortering: 'underlag' | 'ovrigt'): Promise<void> {
  if (sortering === 'ovrigt') {
    const { error: tFel } = await supabase.from('transaktioner').delete().eq('underlag_id', id);
    if (tFel) throw new Error(`Kunde inte ta bort transaktionerna: ${tFel.message}`);
    const { error: vFel } = await supabase.from('verifikationer').delete().eq('underlag_id', id).eq('kalla', 'ai');
    if (vFel) throw new Error(`Kunde inte ta bort verifikationerna: ${vFel.message}`);
  }

  const { error } = await supabase.from('bokforing_underlag').update({
    sortering,
    sortering_orsak: FLYTTAD_FOR_HAND,
    sortering_at: new Date().toISOString(),
    ...(sortering === 'ovrigt' ? {
      transaktioner_utlasta_at: null, transaktioner_antal: null, transaktioner_notering: null, transaktioner_fel: null,
      verifikationer_inlagda_at: null, verifikationer_antal: null, verifikationer_dubbletter: null, verifikationer_fel: null,
      varningar: null, kontroll_status: null, kontroll_saknas: null, kontroll_at: null,
    } : {}),
  }).eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * Raderar underlag — både filerna i bucketen och raderna.
 *
 * Filerna tas bort först. Går det sedan snett med raderna ligger de kvar som
 * "Filen saknas i lagringen" och kan raderas igen, i stället för att filerna
 * blir liggande i bucketen utan att någon ser dem.
 */
export async function raderaUnderlag(supabase: SupabaseClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { data: rows, error: fetchError } = await supabase
    .from('bokforing_underlag')
    .select('file_path, original_path, user_id, sender_email, verifikationer_antal')
    .in('id', ids);
  if (fetchError) throw new Error(fetchError.message);
  if (!rows?.length) return;

  // Originalet följer med (@/lib/underlag/komprimera)
  const sokvagar = rows.flatMap((r) => [r.file_path, r.original_path]).filter(Boolean) as string[];
  if (sokvagar.length) {
    const { error: storageError } = await supabase.storage.from(BUCKET).remove(sokvagar);
    if (storageError) throw new Error(storageError.message);
  }

  // Filernas verifikationer följer med i kaskaden
  const { error } = await supabase.from('bokforing_underlag').delete().in('id', ids);
  if (error) throw new Error(error.message);

  // Fanns samma verifikationer i en annan fil hos kunden tar den över dem —
  // en gång per kund, hur många av kundens filer som än raderades
  const agare = new Map<string, { userId: string | null; email: string | null }>();
  for (const r of rows) {
    if (!r.verifikationer_antal) continue;
    const email = (r.sender_email as string | null)?.trim().toLowerCase() || null;
    agare.set(`${r.user_id ?? ''}|${email ?? ''}`, { userId: r.user_id as string | null, email });
  }
  for (const owner of agare.values()) await reimportAfterDelete(supabase, owner);
}

/** Markerar att kunden skickat något nytt om underlaget, så att Flöde kör om det. */
export async function markeraNyInfo(supabase: SupabaseClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase.from('bokforing_underlag').update({ kund_svar_at: new Date().toISOString() }).in('id', ids);
  if (error) throw new Error(error.message);
}

export type Atgard = 'till_ovrigt' | 'till_underlag' | 'byt_fil' | 'andra_ar' | 'ta_bort';

export interface Forslag {
  id: string;
  underlag_id: string | null;
  atgard: Atgard;
  data: { ny_underlag_id?: string; ar?: number } | null;
}

/** Utför ett godkänt förslag från medarbetaren. Kastar fel med en förklaring om det inte går. */
export async function utforForslag(supabase: SupabaseClient, f: Forslag): Promise<void> {
  const id = f.underlag_id;
  if (!id) throw new Error('Förslaget saknar underlag');
  const { data: u } = await supabase.from('bokforing_underlag').select('id, sortering, definition').eq('id', id).maybeSingle();
  if (!u) throw new Error('Underlaget finns inte längre');

  switch (f.atgard) {
    case 'till_ovrigt':
      await flyttaUnderlag(supabase, id, 'ovrigt');
      return;
    case 'till_underlag':
      await flyttaUnderlag(supabase, id, 'underlag');
      await markeraNyInfo(supabase, [id]);
      return;
    case 'byt_fil': {
      const ny = f.data?.ny_underlag_id;
      if (!ny) throw new Error('Förslaget saknar den nya filen');
      const { data: nyRad } = await supabase.from('bokforing_underlag').select('id, sortering').eq('id', ny).maybeSingle();
      if (!nyRad) throw new Error('Den nya filen finns inte längre');
      if (nyRad.sortering !== 'underlag') await flyttaUnderlag(supabase, ny, 'underlag');
      await markeraNyInfo(supabase, [ny]);
      await raderaUnderlag(supabase, [id]);
      return;
    }
    case 'andra_ar': {
      const ar = Number(f.data?.ar);
      if (!Number.isInteger(ar) || ar < 2000 || ar > 2100) throw new Error('Förslaget har inget giltigt år');
      const definition = { ...((u.definition as Record<string, unknown> | null) ?? {}), ar };
      const { error } = await supabase.from('bokforing_underlag').update({ underlag_ar: ar, definition }).eq('id', id);
      if (error) throw new Error(error.message);
      await markeraNyInfo(supabase, [id]);
      return;
    }
    case 'ta_bort':
      await raderaUnderlag(supabase, [id]);
      return;
    default:
      throw new Error(`Okänd åtgärd: ${f.atgard as string}`);
  }
}
