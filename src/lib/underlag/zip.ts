import type { SupabaseClient } from '@supabase/supabase-js';
import { isSieFile } from '@/lib/sie/parse';
import { importSieUnderlag } from '@/lib/sie/import';
import { sorteringVidUppladdning } from './sortering';
import { komprimeraUnderlagen } from './komprimera';
import { tolkaEml } from './eml';
import { arEml, arZip } from './filtyp';

/**
 * Zip-arkiv packas upp när de kommer in, och varje fil i arkivet blir ett eget
 * underlag — precis som om kunden bifogat filerna en och en. Kunder zippar ofta
 * en hel mapp med kvitton (Google Drive gör det av sig själv när man laddar ner
 * en mapp), och utan uppackningen läste vi aldrig en enda av dem.
 *
 * Filerna sorteras var för sig: kvitton och fakturor blir underlag, en Word-fil
 * hamnar bland övriga filer. Själva arkivet sparas kvar som övrig fil, så att
 * originalet finns, men det läses aldrig ut — då hade allt räknats två gånger.
 *
 * Arkiv i arkivet packas upp i samma veva. Mappstrukturen plattas till; finns
 * samma filnamn i två mappar får det andra mappen framför sig i namnet.
 */

const BUCKET = 'bokforing-underlag';

/** Skydd mot zip-bomber och arkiv som inte är kvitton. */
const MAX_FILER = 200;
const MAX_FIL_BYTES = 50 * 1024 * 1024; // bucketens gräns
const MAX_TOTALT_BYTES = 300 * 1024 * 1024;
const MAX_DJUP = 2;

/** Skräp som datorer lägger i arkiv utan att någon bett om det. */
const SKRAP = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._)/i;

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  txt: 'text/plain',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip',
  eml: 'message/rfc822',
  gif: 'image/gif',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
};

/** Ändelsen för en bilaga utan ändelse i namnet. */
const MIME_EXT: Record<string, string> = Object.fromEntries(Object.entries(MIME).map(([e, m]) => [m, e]));

const ext = (namn: string) => namn.split('.').pop()?.toLowerCase() ?? '';

/** Det som är gemensamt för arkivet och filerna i det: ägare, avsändare, mejlet. */
export interface ZipRad {
  id: string;
  user_id: string | null;
  sender_email: string | null;
  source: string | null;
  gmail_message_id: string | null;
  file_path: string;
  file_name: string;
}

interface Fil { namn: string; bytes: Buffer }

async function lasArkiv(bytes: Buffer, djup: number, prefix: string, ut: Fil[], totalt: { bytes: number }) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(bytes);
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || SKRAP.test(entry.name)) continue;
    if (ut.length >= MAX_FILER) throw new Error(`Arkivet har fler än ${MAX_FILER} filer`);
    const innehall = await entry.async('nodebuffer');
    if (!innehall.length) continue;
    if (innehall.length > MAX_FIL_BYTES) throw new Error(`${entry.name} är större än 50 MB`);
    totalt.bytes += innehall.length;
    if (totalt.bytes > MAX_TOTALT_BYTES) throw new Error('Arkivet är större än 300 MB uppackat');

    const namn = prefix + entry.name;
    if (ext(namn) === 'zip' && djup < MAX_DJUP) {
      await lasArkiv(innehall, djup + 1, namn.replace(/\.zip$/i, '') + '/', ut, totalt);
    } else {
      ut.push({ namn, bytes: innehall });
    }
  }
}

/** Filnamnet utan mappar, utom när två filer annars skulle heta likadant. */
function filnamn(filer: Fil[]): string[] {
  const bas = filer.map((f) => f.namn.split('/').pop() || f.namn);
  return bas.map((b, i) => (bas.indexOf(b) !== i || bas.lastIndexOf(b) !== i ? filer[i].namn.replace(/\//g, ' – ') : b));
}

/** Filer som redan finns hos kunden, som namn|storlek — en mapp mejl innehåller ofta samma bilaga flera gånger. */
async function befintliga(supabase: SupabaseClient, b: ZipRad): Promise<Set<string>> {
  const ut = new Set<string>();
  const kolumn = b.user_id ? 'user_id' : 'sender_email';
  const varde = b.user_id ?? b.sender_email;
  if (!varde) return ut;
  for (let fran = 0; ; fran += 1000) {
    const { data } = await supabase.from('bokforing_underlag').select('file_name, file_size').eq(kolumn, varde).range(fran, fran + 999);
    for (const r of data ?? []) ut.add(`${r.file_name}|${r.file_size}`);
    if ((data ?? []).length < 1000) return ut;
  }
}

/**
 * Sparar filerna ur en behållare (zip eller mejl) som egna underlag, med
 * behållarens ägare, avsändare och mejl. Filer som redan finns hos kunden med
 * samma namn och storlek hoppas över, så en omkörning sparar bara det som
 * saknas. Svarar med id:na på de nya raderna.
 */
async function sparaFiler(supabase: SupabaseClient, b: ZipRad, filer: Fil[], namn: string[]): Promise<string[]> {
  const mapp = b.file_path.slice(0, b.file_path.lastIndexOf('/'));
  const finns = await befintliga(supabase, b);
  const nya: string[] = [];
  for (const [i, fil] of filer.entries()) {
    const fileName = namn[i];
    if (finns.has(`${fileName}|${fil.bytes.length}`)) continue;
    finns.add(`${fileName}|${fil.bytes.length}`);
    const mimeType = MIME[ext(fileName)] ?? 'application/octet-stream';
    const safeName = fileName.replace(/[^a-zA-Z0-9.-]/g, '_').slice(-60) || 'fil';
    const path = `${mapp}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;

    const { error: uppFel } = await supabase.storage.from(BUCKET).upload(path, fil.bytes, { contentType: mimeType, upsert: false });
    if (uppFel) throw new Error(`Kunde inte spara ${fileName}: ${uppFel.message}`);

    const { data: rad, error: radFel } = await supabase.from('bokforing_underlag').insert({
      user_id: b.user_id,
      sender_email: b.sender_email,
      source: b.source,
      gmail_message_id: b.gmail_message_id,
      file_name: fileName,
      file_path: path,
      file_size: fil.bytes.length,
      mime_type: mimeType,
      ...sorteringVidUppladdning(fileName, mimeType, b.sender_email),
    }).select('id').single();

    if (radFel) {
      await supabase.storage.from(BUCKET).remove([path]);
      // Samma fil ur samma mejl finns redan — behållaren har packats upp förut
      if (radFel.code === '23505') continue;
      throw new Error(`Kunde inte spara ${fileName}: ${radFel.message}`);
    }
    if (isSieFile(fileName)) {
      await importSieUnderlag(supabase, rad.id).catch((err) =>
        console.error(`[packa upp] SIE-import av ${fileName}:`, err instanceof Error ? err.message : err));
    }
    // Ett mejl eller arkiv i behållaren packas upp i sin tur
    if (arZip(fileName, mimeType) || arEml(fileName, mimeType)) {
      nya.push(...await packaUpp(supabase, { ...b, id: rad.id, file_path: path, file_name: fileName }));
    }
    nya.push(rad.id);
  }
  // PDF:er och bilder görs kompakta som andra underlag. Kastar aldrig.
  await komprimeraUnderlagen(supabase, nya);
  return nya;
}

async function laddaNer(supabase: SupabaseClient, b: ZipRad): Promise<Buffer> {
  const { data, error } = await supabase.storage.from(BUCKET).download(b.file_path);
  if (error || !data) throw new Error(`Filen finns inte i lagringen: ${error?.message ?? 'okänt fel'}`);
  return Buffer.from(await data.arrayBuffer());
}

/** Packar upp ett zip-arkiv: varje fil i det blir ett eget underlag. Går det inte står felet som varning på arkivet. */
export async function packaUppZip(supabase: SupabaseClient, arkiv: ZipRad): Promise<string[]> {
  try {
    const filer: Fil[] = [];
    await lasArkiv(await laddaNer(supabase, arkiv), 1, '', filer, { bytes: 0 });
    const nya = await sparaFiler(supabase, arkiv, filer, filnamn(filer));
    console.log(`[zip] ${arkiv.file_name}: ${filer.length} filer, ${nya.length} nya underlag`);
    return nya;
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err);
    console.error(`[zip] ${arkiv.file_name} gick inte att packa upp:`, fel);
    await supabase.from('bokforing_underlag').update({ varningar: [`Zip-arkivet gick inte att packa upp: ${fel}`] }).eq('id', arkiv.id);
    return [];
  }
}

/** Mejltexten blir ett eget underlag när den kan vara kvittot: utan bilagor, eller längre än en hälsning. */
const TEXT_MED_BILAGOR = 300;

/**
 * Packar upp en sparad mejlfil (.eml): bilagorna blir egna underlag, och
 * mejltexten ett textunderlag med avsändare, datum och ämne överst. Kunder
 * vidarebefordrar kvitton i mejlets text lika ofta som som bilaga.
 */
export async function packaUppEml(supabase: SupabaseClient, mejl: ZipRad): Promise<string[]> {
  try {
    const d = tolkaEml(await laddaNer(supabase, mejl));
    const filer: Fil[] = d.bilagor.map((b) => ({ namn: b.namn.includes('.') || !MIME_EXT[b.mime] ? b.namn : `${b.namn}.${MIME_EXT[b.mime]}`, bytes: b.bytes }));
    if (d.text && (!d.bilagor.length || d.text.length > TEXT_MED_BILAGOR)) {
      const huvud = [d.fran && `Från: ${d.fran}`, d.datum && `Datum: ${d.datum}`, d.amne && `Ämne: ${d.amne}`].filter(Boolean).join('\n');
      const bas = mejl.file_name.replace(/\.eml$/i, '');
      filer.unshift({ namn: `${bas} (mejltext).txt`, bytes: Buffer.from(`${huvud}\n\n${d.text}`, 'utf8') });
    }
    const nya = await sparaFiler(supabase, mejl, filer, filnamn(filer));
    console.log(`[eml] ${mejl.file_name}: ${filer.length} delar, ${nya.length} nya underlag`);
    return nya;
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err);
    console.error(`[eml] ${mejl.file_name} gick inte att packa upp:`, fel);
    await supabase.from('bokforing_underlag').update({ varningar: [`Mejlet gick inte att packa upp: ${fel}`] }).eq('id', mejl.id);
    return [];
  }
}

/** Packar upp en behållare — zip eller mejl. Annat lämnas orört. */
export function packaUpp(supabase: SupabaseClient, b: ZipRad & { mime_type?: string | null }): Promise<string[]> {
  if (arEml(b.file_name, b.mime_type ?? null)) return packaUppEml(supabase, b);
  if (arZip(b.file_name, b.mime_type ?? null)) return packaUppZip(supabase, b);
  return Promise.resolve([]);
}
