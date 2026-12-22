import type { SupabaseClient } from '@supabase/supabase-js';
import { gorOmFil } from '@/lib/agent/filer';
import { UNDERLAG_BUCKET } from '@/lib/inmail/save-attachments';

const MAX_SIDOR = 5;
/** Vercel släpper igenom 4,5 MB per svar. */
const MAX_SVAR = 4_000_000;

/** De första sidorna av kundens PDF som bilder till frågesidan, eller null när filen inte finns. */
export async function pdfBilder(supabase: SupabaseClient, userId: string, id: string): Promise<string[] | null> {
  const { data: f } = await supabase.from('bokforing_underlag').select('file_name, file_path, original_path, mime_type').eq('id', id).eq('user_id', userId).maybeSingle();
  if (!f) return null;
  const { data: blob, error } = await supabase.storage.from(UNDERLAG_BUCKET).download(f.original_path || f.file_path);
  if (error || !blob) throw new Error(error?.message ?? 'filen gick inte att hämta');
  const { bilder } = await gorOmFil(Buffer.from(await blob.arrayBuffer()), f.file_name, f.mime_type ?? '');
  const ut: string[] = [];
  let storlek = 0;
  for (const b of bilder.slice(0, MAX_SIDOR)) {
    storlek += b.length;
    if (storlek > MAX_SVAR) break;
    ut.push(b);
  }
  return ut;
}
