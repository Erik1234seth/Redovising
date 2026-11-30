import { NextResponse } from 'next/server';
import { toFile } from '@anthropic-ai/sdk';
import * as XLSX from 'xlsx';
import { claude } from '@/lib/agent/klient';
import type { Bifogad } from '@/lib/agent/ko';

/**
 * En fil som bifogas i chatten med medarbetaren. Den laddas upp till
 * Anthropics Files API och skickas sedan med meddelandet som file_id.
 *
 * Bilder och PDF:er går direkt. CSV och textfiler skickas som text, och
 * Excel görs om till text (ett avsnitt per blad) eftersom modellen inte läser
 * xlsx själv. Webbläsaren krymper stora bilder innan de skickas hit.
 */
export const maxDuration = 60;

const MAX_BYTE = 4 * 1024 * 1024; // Vercel tar emot högst 4,5 MB per anrop
const BILDER = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const TEXT = /\.(csv|txt|md|tsv|json)$/i;
const EXCEL = /\.(xlsx|xls|ods)$/i;

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const fil = form?.get('fil');
  if (!(fil instanceof File)) return NextResponse.json({ error: 'Ingen fil skickades' }, { status: 400 });
  if (fil.size > MAX_BYTE) return NextResponse.json({ error: `${fil.name} är för stor (högst 4 MB).` }, { status: 413 });

  const namn = fil.name || 'fil';
  const data = Buffer.from(await fil.arrayBuffer());
  let uppladdning: { data: Buffer; namn: string; mime: string; typ: Bifogad['typ'] };

  if (BILDER.includes(fil.type)) {
    uppladdning = { data, namn, mime: fil.type, typ: 'bild' };
  } else if (fil.type === 'application/pdf' || /\.pdf$/i.test(namn)) {
    uppladdning = { data, namn, mime: 'application/pdf', typ: 'dokument' };
  } else if (EXCEL.test(namn)) {
    const bok = XLSX.read(data, { type: 'buffer' });
    const text = bok.SheetNames
      .map((blad) => `## Blad: ${blad}\n${XLSX.utils.sheet_to_csv(bok.Sheets[blad], { blankrows: false })}`)
      .join('\n\n');
    uppladdning = { data: Buffer.from(text, 'utf8'), namn: `${namn}.txt`, mime: 'text/plain', typ: 'dokument' };
  } else if (fil.type.startsWith('text/') || TEXT.test(namn)) {
    uppladdning = { data, namn: /\.txt$/i.test(namn) ? namn : `${namn}.txt`, mime: 'text/plain', typ: 'dokument' };
  } else {
    return NextResponse.json({ error: `${namn} går inte att bifoga. Bilder, PDF, Excel, CSV och textfiler går bra.` }, { status: 415 });
  }

  try {
    const meta = await claude().beta.files.upload({
      file: await toFile(uppladdning.data, uppladdning.namn, { type: uppladdning.mime }),
    });
    const svar: Bifogad = { file_id: meta.id, namn, typ: uppladdning.typ };
    return NextResponse.json(svar);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
