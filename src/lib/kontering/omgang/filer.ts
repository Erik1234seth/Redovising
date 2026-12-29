import type { SupabaseClient } from '@supabase/supabase-js';
import { oppnaPdf } from '@/lib/pdfjs';
import { spreadsheetToText } from '@/lib/underlag/fil-delar';
import { kompaktPdf, sidTokens, sidskala } from '@/lib/underlag/kompakt-pdf';

/**
 * Filkontrollen före en omgång: varje underlag laddas ner och prövas innan
 * det skickas till OpenAI. Går en enda fil inte att läsa där misslyckas hela
 * anropet, och då blir alla kundens underlag i det utan kontering. Det som
 * inte klarar kontrollen skickas därför inte, och byrån får en varning.
 *
 *   bild      PNG, JPEG, WEBP, GIF — skickas som bild
 *   dokument  PDF och Word — skickas som fil, OpenAI läser texten (och PDF:ens sidor som bild).
 *             PDF:er görs kompakta (@/lib/underlag/kompakt-pdf) — redan när de kommer
 *             in (@/lib/underlag/komprimera), och igen här för filer från före det
 *   text      Excel, CSV, TSV, TXT — görs om till text här, som i dagens flöde
 *
 * Mejl (.eml), zip-arkiv och SIE-filer skickas inte och ger ingen varning:
 * mejlen spelar ingen roll, arkivets filer är redan egna underlag och SIE
 * tolkas med kod.
 */

const BUCKET = 'bokforing-underlag';
/** OpenAIs gräns per fil. */
export const MAX_FIL_BYTE = 50 * 1024 * 1024;
/** En PDF får vara större än så innan den gjorts kompakt — skanningar krymper ofta till en bråkdel. */
const MAX_PDF_IN_BYTE = 100 * 1024 * 1024;
/** Kalkylblad som text: längre än så kortas, och modellen får veta det. */
const MAX_TEXTTECKEN = 150_000;

const BILD: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const DOKUMENT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
};
const TEXT = ['csv', 'tsv', 'txt', 'xls', 'xlsx', 'xlsm'];
const TYSTA = ['eml', 'zip', 'se', 'si', 'sie'];

export interface Underlagsrad {
  id: string;
  file_name: string;
  file_path: string;
  mime_type: string | null;
  file_size: number | null;
  created_at: string;
  source: string | null;
  gmail_message_id: string | null;
}

export type Forberedd =
  | { typ: 'bild'; mime: string; bytes: Buffer }
  | { typ: 'dokument'; mime: string; bytes: Buffer; sidor: number | null; /** Uppskattade tokens för PDF:ens sidor efter deras yta. */ tokens?: number }
  | { typ: 'text'; text: string };

export type Kontroll =
  /** delvis: filen skickas, men något i den kommer inte med. Visas i Granska. */
  | { ok: true; fil: Forberedd; delvis?: string }
  /** tyst: filen ska inte med, men det är inget fel att säga till om. */
  | { ok: false; tyst: boolean; orsak: string };

const ext = (namn: string) => namn.split('.').pop()?.toLowerCase() ?? '';

/** Filtypen ur namnet, och ur mimetypen när namnet saknar ändelse. */
function filtyp(u: Underlagsrad): string {
  const e = ext(u.file_name);
  if (e && e !== u.file_name.toLowerCase()) return e;
  const mime = u.mime_type ?? '';
  const ur = Object.entries({ ...BILD, ...DOKUMENT }).find(([, m]) => m === mime)?.[0];
  if (ur) return ur;
  if (mime === 'text/csv') return 'csv';
  if (mime === 'message/rfc822') return 'eml';
  if (mime.includes('zip')) return 'zip';
  return e;
}

/** Bildens första byte stämmer med filtypen. Ett trasigt foto upptäcks här i stället för hos OpenAI. */
function arBild(bytes: Buffer, typ: string): boolean {
  if (typ === 'png') return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (typ === 'jpg' || typ === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (typ === 'webp') return bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  if (typ === 'gif') return bytes.subarray(0, 3).toString('latin1') === 'GIF';
  return false;
}

/** En JPEG som egentligen är en PNG (eller tvärtom) är vanligt. Då gäller innehållet. */
function bildtypUrInnehall(bytes: Buffer): string | null {
  return Object.keys(BILD).find((t) => arBild(bytes, t)) ?? null;
}

async function pdfInfo(bytes: Buffer): Promise<{ sidor: number; krypterad: boolean }> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(new Uint8Array(bytes), { ignoreEncryption: true });
  return { sidor: pdf.getPageCount(), krypterad: pdf.isEncrypted };
}

/** Så många sidor av en krypterad PDF görs om. Är den längre får byrån veta det. */
const KRYPTERAD_MAX_SIDOR = 100;

/** Mindre bilder än så i en Word- eller Excelfil är loggor och ikoner, inte inklistrade kvitton. */
const MIN_INKLISTRAD_BYTE = 30 * 1024;

/**
 * OpenAI läser bara texten i Word-filer, och kalkylblad görs om till text. Ett
 * kvitto som klistrats in som bild syns då inte för AI:n, så byrån får veta det.
 */
async function inklistradeBilder(bytes: Buffer): Promise<string | undefined> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return undefined;
  try {
    const JSZip = (await import('jszip')).default;
    const bilder = Object.values((await JSZip.loadAsync(bytes)).files).filter((f) => !f.dir && /(^|\/)(media|Pictures)\//.test(f.name));
    let antal = 0;
    for (const b of bilder) if ((await b.async('uint8array')).length > MIN_INKLISTRAD_BYTE) antal++;
    return antal ? `Filen innehåller ${antal} ${antal === 1 ? 'inklistrad bild' : 'inklistrade bilder'} som AI:n inte ser` : undefined;
  } catch {
    return undefined;
  }
}

/**
 * En krypterad PDF — oftast låst mot ändringar och utskrift men öppen att
 * läsa, som många bankers och myndigheters — kan OpenAI inte läsa, och då
 * misslyckas hela anropet med alla filer i det. Sidorna ritas därför om till
 * bilder och läggs i en ny PDF utan kryptering. Kräver filen ett lösenord för
 * att öppnas går det inte, och då skickas den inte.
 */
async function avkryptera(bytes: Buffer): Promise<{ ok: true; bytes: Buffer; sidor: number; avSidor: number; tokens: number } | { ok: false; orsak: string }> {
  let doc;
  try {
    doc = await oppnaPdf(bytes);
  } catch (err) {
    if ((err as { name?: string })?.name === 'PasswordException') return { ok: false, orsak: 'PDF:en är lösenordsskyddad — be kunden skicka den utan lösenord' };
    return { ok: false, orsak: `Den krypterade PDF:en går inte att öppna: ${err instanceof Error ? err.message : err}` };
  }
  try {
    // Duken måste komma från pdfjs egen fabrik: pdfjs har en egen version av
    // @napi-rs/canvas, och dess Path2D går inte att rita på en duk från vår.
    const { PDFDocument } = await import('pdf-lib');
    const ny = await PDFDocument.create();
    const sidor = Math.min(Number(doc.numPages), KRYPTERAD_MAX_SIDOR);
    let tokens = 0;
    for (let i = 1; i <= sidor; i++) {
      const sida = await doc.getPage(i);
      const bas = sida.getViewport({ scale: 1 });
      // Längsta sidan som en bild vi skickar annars, på en sida lika liten som kompakta PDF:er
      const skala = Math.min(BILD_MAX_PX / Math.max(bas.width, bas.height), 3);
      const k = sidskala(bas.width, bas.height);
      const vy = sida.getViewport({ scale: skala });
      const { canvas, context: ctx } = doc.canvasFactory.create(Math.ceil(vy.width), Math.ceil(vy.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await sida.render({ canvasContext: ctx as any, viewport: vy }).promise; // eslint-disable-line @typescript-eslint/no-explicit-any
      const jpg = await ny.embedJpg(canvas.toBuffer('image/jpeg', 85));
      tokens += sidTokens(bas.width * k, bas.height * k);
      ny.addPage([bas.width * k, bas.height * k]).drawImage(jpg, { x: 0, y: 0, width: bas.width * k, height: bas.height * k });
    }
    return { ok: true, bytes: Buffer.from(await ny.save()), sidor, avSidor: Number(doc.numPages), tokens };
  } catch (err) {
    return { ok: false, orsak: `Den krypterade PDF:en gick inte att göra om: ${err instanceof Error ? err.message : err}` };
  } finally {
    await doc.destroy?.();
  }
}

/**
 * Längsta sidan på en bild som skickas. Kvitton och fakturor är fullt läsbara
 * vid 1500 px, och en bild blir ungefär 45 % färre tokens än vid 2048
 * (prövat på kundernas foton och skanningar 2026-11-10). Mindre bilder
 * skickas som de är.
 */
const BILD_MAX_PX = 1500;

/**
 * Mobilfoton är 3–5 MB, och ett anrop tar högst 50 MB filer — utan
 * nedskalning fick bara 16 foton plats, och sidorna i samma köpnota hamnade i
 * olika anrop. Nedskalade till BILD_MAX_PX blir de några hundra kB. Går det inte skickas originalet.
 */
async function skalaNer(bytes: Buffer, mime: string): Promise<{ bytes: Buffer; mime: string }> {
  if (mime === 'image/gif') return { bytes, mime };
  try {
    const sharp = (await import('sharp')).default;
    const ut = await sharp(bytes).rotate()
      .resize({ width: BILD_MAX_PX, height: BILD_MAX_PX, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
    return ut.length < bytes.length ? { bytes: ut, mime: 'image/jpeg' } : { bytes, mime };
  } catch (err) {
    console.warn('[omgang] kunde inte skala ner bilden, skickar originalet:', err instanceof Error ? err.message : err);
    return { bytes, mime };
  }
}

/** Filtyper AI:n kan läsa. SIE-filer, mejl och zip-arkiv skickas aldrig. */
export function kanSkickas(u: Pick<Underlagsrad, 'file_name' | 'mime_type'>): boolean {
  const typ = filtyp(u as Underlagsrad);
  return typ in BILD || typ in DOKUMENT || TEXT.includes(typ);
}

/**
 * Varför AI:n inte kan läsa filen, eller null när den kan (eller när filen
 * hanteras på annat sätt: SIE tolkas med kod, zip och mejl packas upp).
 * Visas i Granska, så att byrån avgör vad filen är.
 */
export function olasbar(u: Pick<Underlagsrad, 'file_name' | 'mime_type'>): string | null {
  const typ = filtyp(u as Underlagsrad);
  if (TYSTA.includes(typ) || kanSkickas(u)) return null;
  return typ && typ !== u.file_name.toLowerCase() ? `Filtypen .${typ} kan inte läsas av AI:n` : 'Filen saknar filändelse och kan inte läsas av AI:n';
}

/** Laddar ner och prövar ett underlag. */
export async function kontrolleraFil(supabase: SupabaseClient, u: Underlagsrad): Promise<Kontroll> {
  const typ = filtyp(u);
  if (TYSTA.includes(typ)) return { ok: false, tyst: true, orsak: typ === 'eml' ? 'Mejl skickas inte' : typ === 'zip' ? 'Zip-arkivets filer är egna underlag' : 'SIE-filer tolkas med kod' };
  const kanda = typ in BILD || typ in DOKUMENT || TEXT.includes(typ);
  if (!kanda) return { ok: false, tyst: false, orsak: `Filtypen .${typ || '?'} kan inte läsas av AI:n` };
  const maxIn = typ === 'pdf' ? MAX_PDF_IN_BYTE : MAX_FIL_BYTE;
  if (u.file_size && u.file_size > maxIn) return { ok: false, tyst: false, orsak: `Filen är större än ${Math.round(maxIn / 1024 / 1024)} MB` };

  const { data, error } = await supabase.storage.from(BUCKET).download(u.file_path);
  if (error || !data) return { ok: false, tyst: false, orsak: `Filen finns inte i lagringen${error?.message ? `: ${error.message}` : ''}` };
  const bytes = Buffer.from(await data.arrayBuffer());
  if (!bytes.length) return { ok: false, tyst: false, orsak: 'Filen är tom' };
  if (bytes.length > maxIn) return { ok: false, tyst: false, orsak: `Filen är större än ${Math.round(maxIn / 1024 / 1024)} MB` };

  if (typ in BILD) {
    const riktig = bildtypUrInnehall(bytes);
    if (!riktig) return { ok: false, tyst: false, orsak: 'Bilden går inte att öppna — filen är trasig eller inte en bild' };
    return { ok: true, fil: { typ: 'bild', ...(await skalaNer(bytes, BILD[riktig])) } };
  }

  if (typ === 'pdf') {
    if (!bytes.subarray(0, 1024).toString('latin1').includes('%PDF')) return { ok: false, tyst: false, orsak: 'PDF:en går inte att öppna — filen är inte en PDF' };
    try {
      const { sidor, krypterad } = await pdfInfo(bytes);
      if (!sidor) return { ok: false, tyst: false, orsak: 'PDF:en har inga sidor' };
      if (krypterad) {
        const ny = await avkryptera(bytes);
        if (!ny.ok) return { ok: false, tyst: false, orsak: ny.orsak };
        if (ny.bytes.length > MAX_FIL_BYTE) return { ok: false, tyst: false, orsak: 'PDF:en är större än 50 MB även omgjord' };
        return {
          ok: true,
          fil: { typ: 'dokument', mime: DOKUMENT.pdf, bytes: ny.bytes, sidor: ny.sidor, tokens: ny.tokens },
          ...(ny.avSidor > ny.sidor ? { delvis: `PDF:en är låst och har ${ny.avSidor} sidor, bara de ${ny.sidor} första lästes` } : {}),
        };
      }
      const kompakt = await kompaktPdf(bytes);
      if (kompakt.andrat.length) console.log(`[omgang] ${u.file_name}: ${kompakt.andrat.join(', ')}`);
      if (kompakt.bytes.length > MAX_FIL_BYTE) return { ok: false, tyst: false, orsak: 'PDF:en är större än 50 MB även komprimerad' };
      return { ok: true, fil: { typ: 'dokument', mime: DOKUMENT.pdf, bytes: kompakt.bytes, sidor, tokens: kompakt.tokens } };
    } catch (err) {
      return { ok: false, tyst: false, orsak: `PDF:en går inte att öppna: ${err instanceof Error ? err.message : err}` };
    }
  }

  if (typ in DOKUMENT) {
    const borjan = bytes.subarray(0, 8);
    const zip = borjan[0] === 0x50 && borjan[1] === 0x4b;
    const ole = borjan.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    const rtf = borjan.toString('latin1').startsWith('{\\rtf');
    const ratt = typ === 'rtf' ? rtf : typ === 'doc' ? ole : zip;
    if (!ratt) return { ok: false, tyst: false, orsak: 'Dokumentet går inte att öppna — filen är trasig' };
    return { ok: true, fil: { typ: 'dokument', mime: DOKUMENT[typ], bytes, sidor: null }, delvis: await inklistradeBilder(bytes) };
  }

  try {
    const text = (await spreadsheetToText(bytes, u.mime_type ?? '', u.file_name)).trim();
    if (!text) return { ok: false, tyst: false, orsak: 'Kalkylbladet är tomt' };
    const kortad = text.length > MAX_TEXTTECKEN;
    const delvis = [kortad ? `Filen är för lång, bara de första ${Math.round((100 * MAX_TEXTTECKEN) / text.length)} % lästes` : '', await inklistradeBilder(bytes)].filter(Boolean).join('. ');
    return { ok: true, ...(delvis ? { delvis } : {}), fil: { typ: 'text', text: kortad ? `${text.slice(0, MAX_TEXTTECKEN)}\n(… filen är längre än så och har kortats)` : text } };
  } catch (err) {
    return { ok: false, tyst: false, orsak: `Kalkylbladet går inte att öppna: ${err instanceof Error ? err.message : err}` };
  }
}

/**
 * Ungefär så många tokens filen blir hos modellen. Bilder och PDF-sidor
 * räknas högt — bättre att dela en omgång i onödan än att gå över gränsen
 * där OpenAI tar dubbelt betalt.
 */
export function uppskattadeTokens(f: Forberedd): number {
  if (f.typ === 'bild') return 1_700;
  if (f.typ === 'text') return Math.ceil(f.text.length / 3);
  if (f.mime === DOKUMENT.pdf) return f.tokens ?? (f.sidor ?? 1) * 4_500;
  return Math.ceil(f.bytes.length / 20);
}
