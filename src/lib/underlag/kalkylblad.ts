import type * as Xlsx from 'xlsx';

/**
 * Läser kalkylblad och textfiler så att inget faller bort eller ändras utan
 * att det märks. Används av Flöde, medarbetaren och förhandsvisningen.
 *
 * xlsx-biblioteket gör fyra saker som vi rättar här:
 *  - Det litar på bladets storlek i filen. Vissa banker skriver fel: filen sa
 *    9 rader fast den hade 595.
 *  - Det skriver Excels vanliga datumformat på amerikanska, 2/1/26 för
 *    1 februari. Datum blir alltid YYYY-MM-DD.
 *  - Det tolkar text i HTML som tal på amerikanska, 12,50 som 1250. Banker
 *    döper ibland en HTML-tabell till .xls.
 *  - Det klarar inte arkiv där storleken står efter varje fil (Handelsbanken).
 *    De packas om.
 *
 * Biblioteket skickas in, så att webbläsaren kan hämta det först när det behövs.
 */

type Bibliotek = Pick<typeof Xlsx, 'read' | 'utils' | 'SSF'>;

export async function lasKalkylblad(XLSX: Bibliotek, data: Uint8Array): Promise<Xlsx.WorkBook> {
  // raw gäller bara text och HTML; talen i riktiga Excelfiler läses som vanligt
  const val: Xlsx.ParsingOptions = { type: 'array', cellNF: true, raw: true };
  let bok: Xlsx.WorkBook;
  try {
    bok = XLSX.read(data, val);
  } catch (err) {
    if (data[0] !== 0x50 || data[1] !== 0x4b) throw err;
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(data);
    bok = XLSX.read(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), val);
  }
  const fran1904 = !!bok.Workbook?.WBProps?.date1904;
  for (const namn of bok.SheetNames) {
    const blad = bok.Sheets[namn];
    let rad = -1;
    let kol = -1;
    for (const [adress, cell] of Object.entries(blad) as [string, Xlsx.CellObject][]) {
      if (adress.startsWith('!')) continue;
      const { r, c } = XLSX.utils.decode_cell(adress);
      rad = Math.max(rad, r);
      kol = Math.max(kol, c);
      if (cell.t === 'n' && typeof cell.v === 'number' && cell.z && XLSX.SSF.is_date(String(cell.z))) {
        const text = datumtext(XLSX, cell.v, fran1904);
        if (text) cell.w = text;
      }
    }
    if (rad >= 0) blad['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rad, c: kol } });
  }
  return bok;
}

/** Excels datumtal som YYYY-MM-DD, med klockslag när det finns. Rena klockslag lämnas som de är. */
function datumtext(XLSX: Bibliotek, tal: number, fran1904: boolean): string | null {
  if (tal < 1) return null;
  const d = XLSX.SSF.parse_date_code(tal, { date1904: fran1904 });
  if (!d) return null;
  const tva = (n: number) => String(n).padStart(2, '0');
  const dag = `${d.y}-${tva(d.m)}-${tva(d.d)}`;
  return d.H || d.M || d.S ? `${dag} ${tva(d.H)}:${tva(d.M)}` : dag;
}

/** Alla blad som CSV-text. Med flera blad får varje en rubrik, så att det syns att de kan visa samma sak. */
export function bladenSomText(XLSX: Bibliotek, bok: Xlsx.WorkBook): string {
  const delar = bok.SheetNames
    .map((namn) => ({ namn, text: XLSX.utils.sheet_to_csv(bok.Sheets[namn], { blankrows: false }).trim() }))
    .filter((d) => d.text);
  return delar.length > 1 ? delar.map((d) => `## Blad: ${d.namn}\n${d.text}`).join('\n\n') : delar[0]?.text ?? '';
}

/** Text ur en CSV- eller textfil. Svenska program och banker sparar ofta i Windows-1252 i stället för UTF-8. */
export function avkodaText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}
