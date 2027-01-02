import { auth, sheets, type sheets_v4 } from 'googleapis/build/src/apis/sheets';
import { REGELARK_ID as spreadsheetId } from './regelark-id';
import { blad, rubrik, slag } from './regelark';
import type { Slag } from './regelverk';

export type Flik = { id: number; rader: string[][]; ogiltiga?: number[] };
export type Ark = Record<Slag, Flik>;

export function googleArk() {
  const email = process.env.GOOGLE_CALENDAR_CLIENT_EMAIL;
  const key = process.env.GOOGLE_CALENDAR_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!email || !key) throw new Error('Google-kontot saknas');
  const api = sheets({ version: 'v4', auth: new auth.JWT({
    email, key, scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  }) }).spreadsheets;

  async function las(): Promise<Ark> {
    const { data } = await api.get({
      spreadsheetId, ranges: slag.map(s => "'" + blad[s].namn + "'!A1:" + (s === 'konto' ? 'H' : 'G')),
      fields: 'sheets(properties(sheetId,title),data(rowData(values(userEnteredValue))))',
    }, { timeout: 10000 });
    const ark = {} as Ark;
    for (const s of slag) {
      const flik = data.sheets?.find(f => f.properties?.title === blad[s].namn);
      const id = flik?.properties?.sheetId;
      if (id == null) throw new Error('Fliken saknas');
      const huvud = rubrik(s);
      const ogiltiga: number[] = [];
      const rader = (flik?.data?.[0]?.rowData ?? []).map((r, i) => huvud.map((_, j) => {
        const c = r.values?.[j]?.userEnteredValue;
        if (c?.formulaValue != null || c?.boolValue != null) {
          if (!i || j >= huvud.length - 2) throw new Error('Ogiltig rubrik eller synkkolumn på ' + blad[s].namn);
          ogiltiga.push(i);
          return c.formulaValue ?? String(c.boolValue);
        }
        return c?.stringValue ?? String(c?.numberValue ?? '');
      }));
      if (JSON.stringify(rader[0]) !== JSON.stringify(huvud)) throw new Error('Kontrollera rubrikerna på ' + blad[s].namn);
      ark[s] = { id, rader, ogiltiga };
    }
    return ark;
  }

  // Läs om direkt före skrivning. Ändra bara berörda celler, så att format och andra rader bevaras.
  async function skriv(fore: Ark, efter: Ark) {
    const requests: sheets_v4.Schema$Request[] = [];
    for (const s of slag) {
      const { id: sheetId, rader } = efter[s];
      for (const [rowIndex, rad] of rader.entries()) {
        const gammal = fore[s].rader[rowIndex];
        if (!gammal) {
          requests.push({ appendCells: { sheetId, fields: 'userEnteredValue,userEnteredFormat',
            rows: [{ values: rad.map(stringValue => ({ userEnteredValue: { stringValue },
              userEnteredFormat: { numberFormat: { type: 'TEXT' }, wrapStrategy: 'WRAP', verticalAlignment: 'MIDDLE' },
            })) }] } });
          continue;
        }
        rad.forEach((v, columnIndex) => {
          if (v !== gammal[columnIndex]) requests.push({ updateCells: {
            start: { sheetId, rowIndex, columnIndex }, fields: 'userEnteredValue',
            rows: [{ values: [{ userEnteredValue: { stringValue: v } }] }],
          } });
        });
        if (rad.some((v, j) => v !== gammal[j] && j < rad.length - 1)) {
          requests.push({ autoResizeDimensions: { dimensions: { sheetId, dimension: 'ROWS', startIndex: rowIndex, endIndex: rowIndex + 1 } } });
        }
      }
    }
    if (!requests.length) return;
    if (JSON.stringify(await las()) !== JSON.stringify(fore)) throw new Error('Arket ändrades under synkningen');
    await api.batchUpdate({ spreadsheetId, requestBody: { requests } }, { timeout: 12000, retry: false });
  }
  return { las, skriv };
}
