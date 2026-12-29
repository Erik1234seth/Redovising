import * as XLSX from 'xlsx';
import { oppnaPdf } from '@/lib/pdfjs';
import { avkodaText, bladenSomText, lasKalkylblad } from '@/lib/underlag/kalkylblad';

/**
 * Gör om en fil till det OpenAIs Agents API kan läsa: text och bilder.
 *
 * Används både för filer som bifogas i chatten (/api/admin/agent/fil) och när
 * medarbetaren själv öppnar ett underlag (verktyget oppna_underlag):
 * - bilder skalas ner och blir en bild
 * - PDF:er blir sin text plus en bild per sida (högst MAX_SIDOR), så att
 *   skannade kvitton också går att läsa
 * - Excel blir text, ett avsnitt per blad; CSV och textfiler blir text
 */

export const BILDTYPER = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const TEXT = /\.(csv|txt|md|tsv|json)$/i;
const EXCEL = /\.(xlsx|xls|ods)$/i;
const BILD_ANDELSE: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
const MAX_TEXT = 200_000;
export const MAX_SIDOR = 10;
/** Längsta sidan på en bild. Kvitton och fakturor är fullt läsbara vid 1500 px (se @/lib/kontering/omgang/filer). */
const BILD_MAX_PX = 1500;

export interface Omgjord { typ: 'bild' | 'dokument'; text: string | null; bilder: string[] }

/** Filtypen går inte att göra om (meddelandet kan visas som det är). */
export class EjLasbar extends Error {}

/** Om gorOmFil klarar filtypen, avgjort på namnet och mimetypen. */
export function gorAttLasa(namn: string, mime: string): boolean {
  const andelse = namn.split('.').pop()?.toLowerCase() ?? '';
  return BILDTYPER.includes(mime) || andelse in BILD_ANDELSE || mime === 'application/pdf' || andelse === 'pdf'
    || EXCEL.test(namn) || mime.startsWith('text/') || TEXT.test(namn);
}

const dataUrl = (bytes: Buffer, mime: string) => `data:${mime};base64,${bytes.toString('base64')}`;

async function skalaNer(bytes: Buffer, mime: string): Promise<string> {
  if (mime === 'image/gif') return dataUrl(bytes, mime);
  try {
    const sharp = (await import('sharp')).default;
    const ut = await sharp(bytes).rotate()
      .resize({ width: BILD_MAX_PX, height: BILD_MAX_PX, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
    return ut.length < bytes.length ? dataUrl(ut, 'image/jpeg') : dataUrl(bytes, mime);
  } catch {
    return dataUrl(bytes, mime);
  }
}

/** PDF:ens text och de första sidorna som bilder. */
async function lasPdf(bytes: Buffer): Promise<{ text: string; bilder: string[]; sidor: number }> {
  const doc = await oppnaPdf(bytes);
  try {
    const sidor = Number(doc.numPages);
    const texter: string[] = [];
    const bilder: string[] = [];
    for (let i = 1; i <= sidor; i++) {
      const sida = await doc.getPage(i);
      const innehall = await sida.getTextContent();
      const t = (innehall.items as { str?: string; hasEOL?: boolean }[])
        .map((it) => (it.str ?? '') + (it.hasEOL ? '\n' : ' ')).join('').trim();
      if (t) texter.push(`--- Sida ${i} ---\n${t}`);
      if (i <= MAX_SIDOR) {
        // Duken måste komma från pdfjs egen fabrik (se avkryptera i @/lib/kontering/omgang/filer)
        const bas = sida.getViewport({ scale: 1 });
        const vy = sida.getViewport({ scale: Math.min(BILD_MAX_PX / Math.max(bas.width, bas.height), 3) });
        const { canvas, context: ctx } = doc.canvasFactory.create(Math.ceil(vy.width), Math.ceil(vy.height));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await sida.render({ canvasContext: ctx as any, viewport: vy }).promise; // eslint-disable-line @typescript-eslint/no-explicit-any
        bilder.push(dataUrl(canvas.toBuffer('image/jpeg', 80), 'image/jpeg'));
      }
    }
    return { text: texter.join('\n\n'), bilder, sidor };
  } finally {
    await doc.destroy?.();
  }
}

/**
 * Gör om filen. Kastar EjLasbar för filtyper som inte går, och vanliga fel
 * (med orsaken) när filen är trasig eller lösenordsskyddad.
 */
export async function gorOmFil(data: Buffer, namn: string, mime: string): Promise<Omgjord> {
  const andelse = namn.split('.').pop()?.toLowerCase() ?? '';
  const bildMime = BILDTYPER.includes(mime) ? mime : BILD_ANDELSE[andelse];
  let ut: Omgjord;
  try {
    if (bildMime) {
      ut = { typ: 'bild', text: null, bilder: [await skalaNer(data, bildMime)] };
    } else if (mime === 'application/pdf' || andelse === 'pdf') {
      const pdf = await lasPdf(data);
      let text = pdf.text || null;
      if (pdf.sidor > MAX_SIDOR) text = `${text ?? ''}\n\n(PDF:en har ${pdf.sidor} sidor; bara de ${MAX_SIDOR} första finns med som bilder.)`.trim();
      ut = { typ: 'dokument', text, bilder: pdf.bilder };
    } else if (EXCEL.test(namn)) {
      const text = bladenSomText(XLSX, await lasKalkylblad(XLSX, data));
      ut = { typ: 'dokument', text, bilder: [] };
    } else if (mime.startsWith('text/') || TEXT.test(namn)) {
      ut = { typ: 'dokument', text: avkodaText(data), bilder: [] };
    } else {
      throw new EjLasbar(`${namn} går inte att läsa. Bilder, PDF, Excel, CSV och textfiler går bra.`);
    }
  } catch (err) {
    if (err instanceof EjLasbar) throw err;
    const orsak = (err as { name?: string })?.name === 'PasswordException' ? 'den är lösenordsskyddad' : err instanceof Error ? err.message : String(err);
    throw new Error(`${namn} gick inte att läsa: ${orsak}`);
  }
  if (ut.text && ut.text.length > MAX_TEXT) ut.text = `${ut.text.slice(0, MAX_TEXT)}\n…(avkortat)`;
  return ut;
}
