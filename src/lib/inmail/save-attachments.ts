import type { SupabaseClient } from '@supabase/supabase-js';
import { isSieFile } from '@/lib/sie/parse';
import { importSieUnderlag } from '@/lib/sie/import';
import { profilForAdress } from './profil';
import { arVarAdress } from '@/lib/underlag/var-fil';
import { sorteringVidUppladdning } from '@/lib/underlag/sortering';
import { arBehallare } from '@/lib/underlag/filtyp';
import { packaUpp } from '@/lib/underlag/zip';
import { komprimeraUnderlagen } from '@/lib/underlag/komprimera';

/**
 * Sparar bilagorna i inkommande mejl som underlag — alla, oavsett filtyp.
 *
 * Ingenting tolkas här eller i mejlflödet i övrigt. Filerna sparas först och
 * tolkas i ett separat steg senare, så att inget kvitto går förlorat för att en
 * AI inte förstod det eller för att filtypen var oväntad.
 *
 * Två vägar in, samma resultat:
 *  - Apps Script (save-attachments.gs) laddar upp varje fil direkt till
 *    lagringen med en engångslänk: `prepareMailUpload` → PUT → `confirmMailUpload`.
 *    Filerna passerar aldrig Vercel, vars gräns på 4,5 MB per anrop annars
 *    stoppat allt större än ett par foton.
 *  - `saveMailAttachments` tar emot base64 i själva mejlanropet. Den finns kvar
 *    för en äldre scriptversion som skickar filerna så.
 *
 * Kopplingen går på avsändarens adress. Har adressen ett konto (direkt eller via
 * person_aliases) sätts user_id också, så att kunden ser underlaget. Dubbletter
 * stoppas på meddelande + filnamn + storlek, så båda vägarna kan köras på samma
 * mejl utan att något sparas två gånger.
 */

export const UNDERLAG_BUCKET = 'bokforing-underlag';

export interface MailFileInfo {
  senderEmail: string;
  messageId: string;
  fileName: string;
  size: number;
  mimeType?: string;
  /** Kunden, när det är vi som skickat filen (sync-mail.gs). Sådana filer sparas inte längre. */
  customerEmail?: string;
  /** En bild kunden klistrat in i mejltexten, inte bifogat (save-attachments.gs, getPastedImages). */
  inklistrad?: boolean;
  /** Engångskörningen bakåt (sparaInklistradeBilderBakat): sparas bara hos kunder med konto. */
  bakat?: boolean;
  /** Filens id på Google Drive, när kunden länkat i stället för att bifoga (drive-lankar.gs). Bara kunder med konto. */
  driveId?: string;
}

function normalize(info: MailFileInfo) {
  return {
    email: info.senderEmail.trim().toLowerCase(),
    messageId: info.messageId,
    fileName: info.fileName?.trim() || 'bilaga',
    size: info.size,
    mimeType: info.mimeType?.trim() || 'application/octet-stream',
    customerEmail: info.customerEmail?.trim().toLowerCase() || null,
    driveId: info.driveId?.trim() || null,
  };
}

/**
 * Kontot filen hör till, via avsändaren. Bilagor i mejl vi själva skickat
 * sparas inte (Eriks beslut 2026-11-21): de är våra egna filer, och hos kunden
 * såg de ut som dubbletter av underlagen. sync-mail.gs skickar dem fortfarande
 * hit med customerEmail, och får 'skipped' tillbaka.
 */
async function agareFor(supabase: SupabaseClient, info: ReturnType<typeof normalize>): Promise<{ userId: string | null; spara: boolean }> {
  if (arVarAdress(info.email)) return { userId: null, spara: false };
  return { userId: await resolveUserId(supabase, info.email), spara: true };
}

export async function resolveUserId(supabase: SupabaseClient, email: string): Promise<string | null> {
  return (await profilForAdress(supabase, email))?.id ?? null;
}

/** Mappen följer kontot när det finns, annars adressen. */
export function folderFor(userId: string | null, email: string): string {
  return userId ?? `mejl/${email.replace(/[^a-z0-9.-]/g, '_')}`;
}

async function alreadySaved(supabase: SupabaseClient, messageId: string, fileName: string, size: number) {
  const { data, error } = await supabase
    .from('bokforing_underlag')
    .select('id')
    .eq('gmail_message_id', messageId)
    .eq('file_name', fileName)
    .eq('file_size', size)
    .limit(1);
  if (error) throw new Error(`Kunde inte läsa bokforing_underlag: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * En inklistrad bild som redan finns från samma avsändare, med samma namn och
 * storlek: en logotyp i signaturen, eller samma kvitto inklistrat igen. Sparas
 * inte en gång till. Är den uppladdad för hand och inte knuten till något mejl
 * knyts den till det här, så att den syns i mejlkonversationen.
 */
async function sammaBildFinns(supabase: SupabaseClient, info: ReturnType<typeof normalize>) {
  const { data, error } = await supabase
    .from('bokforing_underlag')
    .select('id, gmail_message_id')
    .eq('sender_email', info.email)
    .eq('file_name', info.fileName)
    .eq('file_size', info.size)
    .limit(1);
  if (error) throw new Error(`Kunde inte läsa bokforing_underlag: ${error.message}`);
  const rad = data?.[0];
  if (!rad) return false;
  if (!rad.gmail_message_id) {
    const { error: fel } = await supabase.from('bokforing_underlag').update({ gmail_message_id: info.messageId }).eq('id', rad.id);
    if (fel) console.error(`[inmail/underlag] kunde inte knyta ${info.fileName} till mejlet:`, fel.message);
  }
  return true;
}

/**
 * En Drive-fil som kunden redan har hos oss: samma Drive-id, eller samma namn
 * och storlek (bifogad i ett mejl också, uppladdad för hand eller kopierad till
 * en ny mapp). I det andra fallet antecknas id:t på raden.
 */
async function driveFilFinns(supabase: SupabaseClient, userId: string, info: ReturnType<typeof normalize>) {
  const rader = () => supabase.from('bokforing_underlag').select('id, drive_fil_id').eq('user_id', userId);
  const { data: sammaId, error } = await rader().eq('drive_fil_id', info.driveId!).limit(1);
  if (error) throw new Error(`Kunde inte läsa bokforing_underlag: ${error.message}`);
  if (sammaId?.length) return true;
  if (!info.size) return false; // Google-dokument har ingen storlek förrän de gjorts om till en fil

  const { data: sammaFil, error: fel } = await rader().eq('file_name', info.fileName).eq('file_size', info.size).limit(1);
  if (fel) throw new Error(`Kunde inte läsa bokforing_underlag: ${fel.message}`);
  const rad = sammaFil?.[0];
  if (!rad) return false;
  if (!rad.drive_fil_id) await supabase.from('bokforing_underlag').update({ drive_fil_id: info.driveId }).eq('id', rad.id);
  return true;
}

/** Vilka av filerna i en länkad Drive-mapp som kunden redan har hos oss. `konto` är false när avsändaren inte är kund. */
export async function driveKoll(supabase: SupabaseClient, senderEmail: string, driveIds: string[]): Promise<{ konto: boolean; finns: string[] }> {
  const email = String(senderEmail ?? '').trim().toLowerCase();
  const userId = email.includes('@') && !arVarAdress(email) ? await resolveUserId(supabase, email) : null;
  if (!userId) return { konto: false, finns: [] };
  const finns: string[] = [];
  for (let i = 0; i < Math.min(driveIds.length, 500); i += 100) {
    const { data, error } = await supabase.from('bokforing_underlag').select('drive_fil_id')
      .eq('user_id', userId).in('drive_fil_id', driveIds.slice(i, i + 100).map(String));
    if (error) throw new Error(`Kunde inte läsa bokforing_underlag: ${error.message}`);
    finns.push(...(data ?? []).map((r) => r.drive_fil_id as string));
  }
  return { konto: true, finns };
}

function validate(info: MailFileInfo) {
  if (!info.senderEmail?.includes('@')) throw new Error('senderEmail krävs');
  if (!info.messageId) throw new Error('messageId krävs');
  if (!Number.isFinite(info.size) || info.size < 0) throw new Error('size krävs');
}

/** Steg 1: ger en engångslänk att ladda upp filen till, om den inte redan finns. */
export async function prepareMailUpload(
  supabase: SupabaseClient,
  raw: MailFileInfo,
): Promise<{ status: 'exists' | 'skipped' } | { status: 'upload'; path: string; signedUrl: string }> {
  validate(raw);
  const info = normalize(raw);

  if (await alreadySaved(supabase, info.messageId, info.fileName, info.size)) return { status: 'exists' };

  const { userId, spara } = await agareFor(supabase, info);
  if (!spara || ((raw.bakat || info.driveId) && !userId)) return { status: 'skipped' };
  if (info.driveId && await driveFilFinns(supabase, userId!, info)) return { status: 'exists' };
  if (raw.inklistrad && await sammaBildFinns(supabase, info)) return { status: 'exists' };
  const safeName = info.fileName.replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, 60) || 'bilaga';
  const path = `${folderFor(userId, info.email)}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;

  const { data, error } = await supabase.storage.from(UNDERLAG_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error(`Kunde inte skapa uppladdningslänk: ${error?.message ?? 'okänt fel'}`);

  return { status: 'upload', path: data.path, signedUrl: data.signedUrl };
}

/** Steg 2: skriver raden när filen ligger i lagringen. */
export async function confirmMailUpload(
  supabase: SupabaseClient,
  raw: MailFileInfo & { path: string },
): Promise<{ status: 'saved' | 'exists' | 'skipped' }> {
  validate(raw);
  const info = normalize(raw);
  const { userId, spara } = await agareFor(supabase, info);
  if (!spara) return { status: 'skipped' };

  // Sökvägen kommer från scriptet — den måste ligga i den mapp vi själva delade ut
  const folder = folderFor(userId, info.email);
  if (!raw.path?.startsWith(`${folder}/`)) throw new Error('path hör inte till avsändaren');

  // En rad som pekar på en fil som aldrig kom fram är värre än ingen rad
  const { error: missing } = await supabase.storage.from(UNDERLAG_BUCKET).createSignedUrl(raw.path, 60);
  if (missing) throw new Error(`Filen finns inte i lagringen: ${missing.message}`);

  return insertRow(supabase, userId, info, raw.path);
}

async function insertRow(
  supabase: SupabaseClient,
  userId: string | null,
  info: ReturnType<typeof normalize>,
  path: string,
): Promise<{ status: 'saved' | 'exists' }> {
  const { data: saved, error } = await supabase.from('bokforing_underlag').insert({
    user_id: userId,
    sender_email: info.email,
    source: 'mejl',
    gmail_message_id: info.messageId,
    file_name: info.fileName,
    file_path: path,
    file_size: info.size,
    mime_type: info.mimeType,
    drive_fil_id: info.driveId,
    ...sorteringVidUppladdning(info.fileName, info.mimeType, info.email),
  }).select('id').single();

  if (error) {
    // Dubblett: någon hann före. Filen vi just laddade upp behövs inte.
    await supabase.storage.from(UNDERLAG_BUCKET).remove([path]);
    if (error.code === '23505') return { status: 'exists' };
    throw new Error(`Kunde inte spara ${info.fileName}: ${error.message}`);
  }

  // SIE-filer tolkas med kod direkt, så verifikationerna hamnar hos kunden.
  // Går det inte står felet på underlaget — filen är sparad oavsett.
  if (isSieFile(info.fileName)) {
    await importSieUnderlag(supabase, saved.id).catch((err) =>
      console.error(`[inmail/underlag] SIE-import av ${info.fileName}:`, err instanceof Error ? err.message : err));
  }

  // Ett zip-arkiv eller ett bifogat mejl packas upp innan svaret går tillbaka:
  // Apps Script anropar mejlflödet strax efter, och då ska filerna redan finnas där
  // Ingen AI körs här — Flöde läser och sorterar filen (sedan 2026-11-09)
  if (arBehallare(info.fileName, info.mimeType)) {
    await packaUpp(supabase, {
      id: saved.id, user_id: userId, sender_email: info.email, source: 'mejl',
      gmail_message_id: info.messageId, file_path: path, file_name: info.fileName, mime_type: info.mimeType,
    });
  }

  // PDF:er och bilder görs kompakta direkt; originalet sparas bredvid. Kastar aldrig.
  await komprimeraUnderlagen(supabase, [saved.id]);

  return { status: 'saved' };
}

/**
 * Sparar bilagor som skickats med som base64 i själva mejlanropet. Används när
 * scriptet är en äldre version som inte laddar upp själv. Kastar aldrig — ett
 * misslyckat sparande här får inte stoppa resten av mejlflödet.
 */
export async function saveMailAttachments(params: {
  supabase: SupabaseClient;
  senderEmail: string;
  messageId: string;
  attachments: Array<{ base64?: string; mimeType?: string; name?: string }>;
}): Promise<number> {
  const { supabase, senderEmail, messageId } = params;
  const withData = params.attachments.filter((a) => a?.base64);
  if (!withData.length || !senderEmail?.includes('@')) return 0;

  let saved = 0;
  for (const [i, att] of withData.entries()) {
    const bytes = Buffer.from(att.base64!, 'base64');
    const info: MailFileInfo = {
      senderEmail,
      messageId,
      fileName: att.name?.trim() || `bilaga-${i + 1}`,
      size: bytes.length,
      mimeType: att.mimeType,
    };

    try {
      const prepared = await prepareMailUpload(supabase, info);
      if (prepared.status !== 'upload') continue;

      const { error } = await supabase.storage
        .from(UNDERLAG_BUCKET)
        .upload(prepared.path, bytes, { contentType: normalize(info).mimeType, upsert: false });
      if (error) throw new Error(`Kunde inte ladda upp: ${error.message}`);

      const result = await confirmMailUpload(supabase, { ...info, path: prepared.path });
      if (result.status === 'saved') saved++;
    } catch (err) {
      console.error(`[inmail/underlag] ${info.fileName} från ${senderEmail}:`, err instanceof Error ? err.message : err);
    }
  }
  return saved;
}
