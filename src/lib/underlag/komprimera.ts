import type { SupabaseClient } from '@supabase/supabase-js';
import { kompaktPdf } from './kompakt-pdf';

/**
 * Gör ett underlag kompakt när det kommer in, så att Flöde och allt annat får
 * en liten fil att läsa:
 *   PDF   sidorna skalas till en fjärdedels A4 och stora bilder krymps (./kompakt-pdf)
 *   bild  längsta sidan högst BILD_MAX_PX, samma filformat som förut
 *
 * Originalet sparas först, precis som kunden skickade det, under
 * ORIGINALMAPP/<samma sökväg> (kolumnen original_path). Sedan skrivs den
 * kompakta filen över på file_path. Går kopieringen inte rörs ingenting.
 * file_size ändras inte: dubblettkollen för mejlbilagor jämför originalets
 * storlek. komprimerad_at sätts även när filen inte behövde ändras, så att den
 * inte prövas igen.
 *
 * Kastar aldrig — ett underlag som inte gick att göra kompakt är fortfarande
 * ett sparat underlag, och Flöde gör PDF:er kompakta själv också.
 */

const BUCKET = 'bokforing-underlag';
export const ORIGINALMAPP = 'original';
/** Som för foton i Flöde (@/lib/kontering/omgang/filer): fullt läsbara kvitton och fakturor. */
const BILD_MAX_PX = 1500;
/** Större filer laddas inte ner för att göras kompakta — de får vara som de är. */
const MAX_BYTE = 100 * 1024 * 1024;

const ext = (namn: string) => namn.split('.').pop()?.toLowerCase() ?? '';

type Typ = 'pdf' | 'jpeg' | 'png' | 'webp';

function typFor(namn: string, mime: string | null): Typ | null {
  const e = ext(namn);
  if (e === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (e === 'jpg' || e === 'jpeg' || mime === 'image/jpeg') return 'jpeg';
  if (e === 'png' || mime === 'image/png') return 'png';
  if (e === 'webp' || mime === 'image/webp') return 'webp';
  return null;
}

const MIME: Record<Typ, string> = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Bilden nedskalad i samma format. Null när den inte blir mindre. */
async function kompaktBild(bytes: Buffer, typ: Exclude<Typ, 'pdf'>): Promise<Buffer | null> {
  const sharp = (await import('sharp')).default;
  // rotate() vänder fotot efter kamerans orienteringsuppgift innan den försvinner
  const bild = sharp(bytes).rotate().resize({ width: BILD_MAX_PX, height: BILD_MAX_PX, fit: 'inside', withoutEnlargement: true });
  const ut = typ === 'jpeg' ? await bild.jpeg({ quality: 85 }).toBuffer()
    : typ === 'png' ? await bild.png({ compressionLevel: 9 }).toBuffer()
    : await bild.webp({ quality: 85 }).toBuffer();
  return ut.length < bytes.length * 0.9 ? ut : null;
}

export interface Underlagsfil {
  id: string;
  file_name: string;
  file_path: string;
  mime_type: string | null;
}

/**
 * Svarar med vad som gjordes, för loggen. Med `prova` räknas allt ut men
 * ingenting skrivs (engångskörningen, scripts/underlag-komprimera.mts).
 */
export async function komprimeraUnderlag(supabase: SupabaseClient, u: Underlagsfil, { prova = false } = {}): Promise<string> {
  const klar = async (vad: string, falt: Record<string, unknown> = {}) => prova ? vad :
    supabase.from('bokforing_underlag').update({ komprimerad_at: new Date().toISOString(), ...falt }).eq('id', u.id)
      .then(({ error }) => (error ? `${vad} (kunde inte markeras: ${error.message})` : vad));
  try {
    const typ = typFor(u.file_name, u.mime_type);
    if (!typ) return await klar('filtypen görs inte kompakt');

    const { data, error } = await supabase.storage.from(BUCKET).download(u.file_path);
    if (error || !data) return `filen gick inte att hämta: ${error?.message ?? 'okänt fel'}`;
    const bytes = Buffer.from(await data.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTE) return await klar(bytes.length ? 'för stor att göra kompakt' : 'filen är tom');

    let ny: Buffer | null = null;
    let vad = '';
    if (typ === 'pdf') {
      if (!bytes.subarray(0, 1024).toString('latin1').includes('%PDF')) return await klar('inte en PDF');
      const k = await kompaktPdf(bytes);
      if (k.andrat.length) { ny = k.bytes; vad = k.andrat.join(', '); }
    } else {
      ny = await kompaktBild(bytes, typ);
      if (ny) vad = `bilden ${Math.round(bytes.length / 1024)} → ${Math.round(ny.length / 1024)} kB`;
    }
    if (!ny) return await klar('behövde inte ändras');
    if (prova) return `skulle göras kompakt: ${vad}`;

    // Originalet först. Finns kopian redan (en tidigare körning som avbröts) duger den.
    const originalPath = `${ORIGINALMAPP}/${u.file_path}`;
    const { error: kopiaFel } = await supabase.storage.from(BUCKET).copy(u.file_path, originalPath);
    if (kopiaFel && !/exists/i.test(kopiaFel.message)) return `originalet gick inte att spara, filen rördes inte: ${kopiaFel.message}`;

    const { error: uppFel } = await supabase.storage.from(BUCKET).upload(u.file_path, ny, { contentType: MIME[typ], upsert: true });
    if (uppFel) return `den kompakta filen gick inte att spara, originalet ligger kvar: ${uppFel.message}`;
    return await klar(vad, { original_path: originalPath });
  } catch (err) {
    return `fel: ${err instanceof Error ? err.message : String(err)}`;
  }
}

/** Gör flera underlag kompakta, ett i taget, och loggar vad som hände. */
export async function komprimeraUnderlagen(supabase: SupabaseClient, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { data, error } = await supabase.from('bokforing_underlag')
    .select('id, file_name, file_path, mime_type').in('id', ids).is('komprimerad_at', null);
  if (error) { console.error('[komprimera] kunde inte läsa underlagen:', error.message); return; }
  for (const u of (data ?? []) as Underlagsfil[]) {
    console.log(`[komprimera] ${u.file_name}: ${await komprimeraUnderlag(supabase, u)}`);
  }
}
