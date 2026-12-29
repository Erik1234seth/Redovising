import * as XLSX from 'xlsx';
import { avkodaText, bladenSomText, lasKalkylblad } from './kalkylblad';

/**
 * Gör ett underlag till delar som en AI kan läsa.
 *
 * Underlagen ser ut hur som helst: ett fotograferat kvitto, en faktura som
 * PDF, ett kontoutdrag på tjugo sidor eller en Excel-export från banken.
 * Bilder och PDF:er skickas som de är — modellen tittar på sidan, precis som
 * när man släpper filen i ett chattfönster. Kalkylblad har inga sidor att se
 * på och görs om till text.
 */

export function isPdf(mimeType: string, fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.pdf') || mimeType === 'application/pdf';
}

export function isImage(mimeType: string, fileName: string): boolean {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return ['png', 'jpg', 'jpeg'].includes(ext) || mimeType === 'image/png' || mimeType === 'image/jpeg';
}

export function imageMimeType(mimeType: string, fileName: string): string {
  if (mimeType === 'image/png' || mimeType === 'image/jpeg') return mimeType;
  return fileName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
}

/**
 * Kalkylblad, CSV och textfiler har inga sidor att titta på. De görs om till
 * text, med alla blad, och lämnas till samma AI.
 */
export async function spreadsheetToText(buffer: Buffer, mimeType: string, fileName: string): Promise<string> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const text = ['csv', 'tsv', 'txt'].includes(ext) || (!/^xl/.test(ext) && mimeType.startsWith('text/'));
  // En Excelfil som döpts till .csv är fortfarande en Excelfil (den börjar som ett zip-arkiv)
  if (text && !(buffer[0] === 0x50 && buffer[1] === 0x4b)) return avkodaText(buffer);
  return bladenSomText(XLSX, await lasKalkylblad(XLSX, buffer));
}

/** En bild är alltid en del — modellen ser hela kvittot på en gång. */
export function buildImageParts(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  instruktion = 'Läs av varje transaktionsrad på bilden, uppifrån och ner. Ta med alla rader.',
): unknown[] {
  return [
    [
      { type: 'image_url', image_url: { url: `data:${imageMimeType(mimeType, fileName)};base64,${buffer.toString('base64')}` } },
      { type: 'text', text: instruktion },
    ],
  ];
}
