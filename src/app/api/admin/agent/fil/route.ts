import { NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { createServerClient } from '@/lib/supabase-server';
import type { Bifogad } from '@/lib/agent/ko';

/**
 * En fil som bifogas i chatten med medarbetaren.
 *
 * OpenAIs Agents API tar bara text och bilder i meddelanden, så filen görs om
 * här och sparas i agent_bilagor tills meddelandet skickas (innehall() i
 * @/lib/agent/ko läser den):
 * - bilder skalas ner och blir en bild
 * - PDF:er blir sin text plus en bild per sida (högst MAX_SIDOR), så att
 *   skannade kvitton också går att läsa
 * - Excel blir text, ett avsnitt per blad; CSV och textfiler blir text
 */
export const maxDuration = 60;

const MAX_BYTE = 4 * 1024 * 1024; // Vercel tar emot högst 4,5 MB per anrop
const BILDER = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const TEXT = /\.(csv|txt|md|tsv|json)$/i;
const EXCEL = /\.(xlsx|xls|ods)$/i;
const MAX_TEXT = 200_000;
const MAX_SIDOR = 10;
/** Längsta sidan på en bild. Kvitton och fakturor är fullt läsbara vid 1500 px (se @/lib/kontering/omgang/filer). */
const BILD_MAX_PX = 1500;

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
  // pdfjs laddar @napi-rs/canvas på ett sätt som Vercel inte ser, och utan den
  // går PDF:en inte att läsa. Importen här gör att paketet följer med i
  // funktionen (samma som i @/app/api/bokforing/analyze-receipt).
  await import('@napi-rs/canvas');
  const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs'); // eslint-disable-line @typescript-eslint/no-explicit-any
  const { resolve } = await import('path');
  pdfjsLib.GlobalWorkerOptions.workerSrc = `file://${resolve(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')}`;
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes), password: '' }).promise;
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

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const fil = form?.get('fil');
  if (!(fil instanceof File)) return NextResponse.json({ error: 'Ingen fil skickades' }, { status: 400 });
  if (fil.size > MAX_BYTE) return NextResponse.json({ error: `${fil.name} är för stor (högst 4 MB).` }, { status: 413 });

  const namn = (fil.name || 'fil').slice(0, 150);
  const data = Buffer.from(await fil.arrayBuffer());
  let typ: Bifogad['typ'] = 'dokument';
  let text: string | null = null;
  let bilder: string[] = [];

  try {
    if (BILDER.includes(fil.type)) {
      typ = 'bild';
      bilder = [await skalaNer(data, fil.type)];
    } else if (fil.type === 'application/pdf' || /\.pdf$/i.test(namn)) {
      const pdf = await lasPdf(data);
      bilder = pdf.bilder;
      text = pdf.text || null;
      if (pdf.sidor > MAX_SIDOR) text = `${text ?? ''}\n\n(PDF:en har ${pdf.sidor} sidor; bara de ${MAX_SIDOR} första finns med som bilder.)`.trim();
    } else if (EXCEL.test(namn)) {
      const bok = XLSX.read(data, { type: 'buffer' });
      text = bok.SheetNames
        .map((blad) => `## Blad: ${blad}\n${XLSX.utils.sheet_to_csv(bok.Sheets[blad], { blankrows: false })}`)
        .join('\n\n');
    } else if (fil.type.startsWith('text/') || TEXT.test(namn)) {
      text = data.toString('utf8');
    } else {
      return NextResponse.json({ error: `${namn} går inte att bifoga. Bilder, PDF, Excel, CSV, textfiler och zip går bra.` }, { status: 415 });
    }
  } catch (err) {
    const orsak = (err as { name?: string })?.name === 'PasswordException' ? 'den är lösenordsskyddad' : err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `${namn} gick inte att läsa: ${orsak}` }, { status: 422 });
  }

  if (text && text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n…(avkortat)`;

  const { data: rad, error } = await createServerClient().from('agent_bilagor')
    .insert({ namn, typ, text, bilder })
    .select('id')
    .single();
  if (error || !rad) return NextResponse.json({ error: error?.message ?? 'Kunde inte spara filen' }, { status: 500 });

  const svar: Bifogad = { file_id: rad.id as string, namn, typ };
  return NextResponse.json(svar);
}
