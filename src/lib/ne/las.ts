import type { SupabaseClient } from '@supabase/supabase-js';
import { oppnaPdf } from '@/lib/pdfjs';
import { tolkaForraNe, type ForraNe, type SparadNe, type Textbit } from './forra-aret';

/** Läser förra årets NE-bilaga ur filen. Rutten som använder det behöver PDFJS i next.config.ts. */

const BUCKET = 'bokforing-underlag';

export async function neUrPdf(bytes: Buffer): Promise<ForraNe | null> {
  const pdf = await oppnaPdf(bytes);
  try {
    const bitar: Textbit[] = [];
    for (let sida = 1; sida <= Math.min(pdf.numPages, 4); sida++) {
      const { items } = await (await pdf.getPage(sida)).getTextContent();
      for (const it of items as { str?: string; transform: number[]; height: number }[]) {
        const text = it.str?.trim();
        if (text) bitar.push({ sida, x: it.transform[4], y: it.transform[5], hojd: it.height, text });
      }
    }
    return tolkaForraNe(bitar);
  } finally {
    await pdf.destroy?.();
  }
}

/**
 * NE-bilagan på underlaget. Läses ur filen första gången, alltså när kundkortet
 * laddas om efter uppladdningen, och sparas där. Null när underlaget är borta.
 */
export async function neBilagan(supabase: SupabaseClient, underlagId: string): Promise<SparadNe | null> {
  const { data: u, error } = await supabase.from('bokforing_underlag').select('file_path, original_path, ne_bilaga').eq('id', underlagId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa underlaget: ${error.message}`);
  if (!u || u.ne_bilaga) return (u?.ne_bilaga as SparadNe | undefined) ?? null;
  // Originalet: den kompakta kopian är förminskad (@/lib/underlag/komprimera)
  const { data: fil, error: hFel } = await supabase.storage.from(BUCKET).download(u.original_path ?? u.file_path);
  if (hFel || !fil) throw new Error(`Kunde inte hämta filen: ${hFel?.message ?? 'tom'}`);
  const ne: SparadNe = await neUrPdf(Buffer.from(await fil.arrayBuffer())).catch((err) => {
    console.error('[ne/las]', underlagId, err instanceof Error ? err.message : err);
    return null;
  }) ?? { olasbar: true };
  const { error: sFel } = await supabase.from('bokforing_underlag').update({ ne_bilaga: ne }).eq('id', underlagId);
  if (sFel) throw new Error(`Kunde inte spara avläsningen: ${sFel.message}`);
  return ne;
}
