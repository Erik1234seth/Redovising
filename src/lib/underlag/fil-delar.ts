import * as XLSX from 'xlsx';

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

// Vissa banker (t.ex. Handelsbanken) exporterar xlsx-filer där storleken står
// efter varje fil i zip-arkivet i stället för före. XLSX klarar inte det, så
// arkivet packas om till ett vanligt zip först.
async function repackXlsx(buffer: Buffer): Promise<Buffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// Kalkylblad och CSV har inga sidor att titta på — de görs om till text
// och lämnas till samma AI.
export async function spreadsheetToText(buffer: Buffer, mimeType: string, fileName: string): Promise<string> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'csv' || mimeType === 'text/csv' || mimeType === 'text/plain') {
    return buffer.toString('utf-8');
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  } catch {
    workbook = XLSX.read(await repackXlsx(buffer), { type: 'buffer', cellDates: true });
  }

  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_csv(sheet);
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
