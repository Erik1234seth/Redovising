import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Dokument i flera sidor som kommit in som separata filer — ett kvitto
 * fotograferat sida för sida. Den lägsta sidan är huvudunderlaget och de andra
 * har `del_av` satt till den. Bara huvudunderlaget läses ut, och då med alla
 * sidor som ett dokument.
 */

/** Vad ett underlag är (`bokforing_underlag.definition`). */
interface Definition {
  kategori: 'transaktioner' | 'verifikationer' | 'ovrigt';
  /** T.ex. "Kvitto", "Leverantörsfaktura", "Kontoutdrag", "Verifikationslista", "NE-bilaga". */
  dokumenttyp: string;
  /** En mening om vad underlaget gäller. */
  beskrivning: string;
  /** Året underlaget hör till, null när det inte framgår. */
  ar: number | null;
  /** Varför AI:n valde kategori och år. */
  motivering: string;
  /** Modellen, eller "regel" när ingen AI behövdes. */
  modell: string;
  /**
   * Det som känner igen dokumentet när det kommer i flera sidor. Fylls i bara
   * när det står på underlaget — alla underlag har det inte.
   */
  dokumentnummer?: string | null;
  orgnr?: string | null;
  motpart?: string | null;
  datum?: string | null;
  /** "Sida 1 (2)" ger sida 1 och antalSidor 2. */
  sida?: number | null;
  antalSidor?: number | null;
}

interface Sidrad {
  id: string;
  file_name: string;
  file_path: string;
  mime_type: string | null;
  definition: Definition | null;
}

/** Dokumentets övriga sidor i ordning — huvudunderlaget självt ingår inte. */
export async function dokumentetsSidor(supabase: SupabaseClient, huvudId: string): Promise<Sidrad[]> {
  const { data, error } = await supabase.from('bokforing_underlag')
    .select('id, file_name, file_path, mime_type, definition').eq('del_av', huvudId);
  if (error) throw new Error(`Kunde inte läsa dokumentets sidor: ${error.message}`);
  return (data ?? []).sort((a, b) => (a.definition?.sida ?? 0) - (b.definition?.sida ?? 0));
}
