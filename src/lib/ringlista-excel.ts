import * as XLSX from 'xlsx';

/**
 * Ringlistan som Excel-fil, åt båda hållen.
 *
 * Exporten har en rubrikrad med kolumnerna nedan. Importen läser både den
 * filen (rubrikerna avgör kolumnerna, ordningen spelar ingen roll) och den
 * köpta listans format utan rubriker: namn, personnummer, bransch, SNI,
 * SNI-grupp, mejl, telefon, adress, postnr, ort, registrerad, reklam.
 */

export type Falt = 'namn' | 'personnummer' | 'bransch' | 'sni' | 'email' | 'telefon' | 'adress' | 'postnr' | 'ort'
  | 'registrerad' | 'reklam' | 'anteckning' | 'status';

export type ImportRad = Partial<Record<Falt, string>>;

const STATUS_NAMN: Record<string, string> = { ej_ringd: 'Ej ringd', ringd: 'Ringd', ej_intresserad: 'Ej intresserad' };

// Rubrikerna i exporten, i den ordning de skrivs ut. "Info skickad" och
// "Senast ändrad" är bara till för att läsa — importen rör dem inte.
const KOLUMNER: { falt: Falt | 'info_skickad_at' | 'updated_at'; rubrik: string }[] = [
  { falt: 'namn', rubrik: 'Namn' },
  { falt: 'personnummer', rubrik: 'Personnummer' },
  { falt: 'bransch', rubrik: 'Bransch' },
  { falt: 'sni', rubrik: 'SNI' },
  { falt: 'email', rubrik: 'Mejl' },
  { falt: 'telefon', rubrik: 'Telefon' },
  { falt: 'adress', rubrik: 'Adress' },
  { falt: 'postnr', rubrik: 'Postnr' },
  { falt: 'ort', rubrik: 'Ort' },
  { falt: 'registrerad', rubrik: 'Registrerad' },
  { falt: 'reklam', rubrik: 'Reklam' },
  { falt: 'status', rubrik: 'Status' },
  { falt: 'anteckning', rubrik: 'Anteckning' },
  { falt: 'info_skickad_at', rubrik: 'Info skickad' },
  { falt: 'updated_at', rubrik: 'Senast ändrad' },
];

// Den köpta listans kolumner, utan rubrikrad. null = hoppas över (SNI-gruppens text).
const KOPT_LISTA: (Falt | null)[] = ['namn', 'personnummer', 'bransch', 'sni', null, 'email', 'telefon', 'adress', 'postnr', 'ort', 'registrerad', 'reklam'];

const datum = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10) : '');

export function byggExport(rader: Record<string, unknown>[]): Buffer {
  const aoa: unknown[][] = [KOLUMNER.map((k) => k.rubrik)];
  for (const r of rader) {
    aoa.push(KOLUMNER.map(({ falt }) => {
      const v = r[falt];
      if (falt === 'status') return STATUS_NAMN[String(v)] ?? v;
      if (falt === 'info_skickad_at' || falt === 'updated_at') return datum(v);
      return v ?? '';
    }));
  }
  const ark = XLSX.utils.aoa_to_sheet(aoa);
  ark['!cols'] = KOLUMNER.map((k) => ({ wch: k.falt === 'namn' || k.falt === 'bransch' || k.falt === 'anteckning' ? 30 : k.falt === 'email' || k.falt === 'adress' ? 26 : 14 }));
  ark['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: KOLUMNER.length - 1 } }) };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ark, 'Ringlista');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
}

const normalisera = (s: string) => s.toLowerCase().replace(/[^a-zåäö]/g, '');

// Rubriker som känns igen, utöver exportens egna
const RUBRIK_ALIAS: Record<string, Falt> = {
  ...Object.fromEntries(KOLUMNER.filter((k) => k.falt !== 'info_skickad_at' && k.falt !== 'updated_at').map((k) => [normalisera(k.rubrik), k.falt as Falt])),
  email: 'email', epost: 'email', mejladress: 'email', mail: 'email',
  mobil: 'telefon', mobilnummer: 'telefon', telefonnummer: 'telefon',
  postnummer: 'postnr', anteckningar: 'anteckning', kommentar: 'anteckning', foretag: 'namn', företag: 'namn',
};

function cellTillText(v: unknown, falt: Falt): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
    // Excel tappar inledande nolla på telefonnummer som sparats som tal
    if (falt === 'telefon') { const s = String(v); return s.length === 9 ? `0${s}` : s; }
    if (falt === 'registrerad') return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    return String(v);
  }
  return String(v ?? '').trim();
}

/**
 * Läser första fliken. harRubriker säger om filen har en rubrikrad (som
 * exporten) eller är i den köpta listans format.
 */
export function lasImport(fil: ArrayBuffer): { rader: ImportRad[]; harRubriker: boolean } {
  const wb = XLSX.read(fil, { type: 'array', cellDates: true });
  const ark = wb.Sheets[wb.SheetNames[0]];
  if (!ark) throw new Error('Filen har ingen flik');
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ark, { header: 1, defval: '', raw: true });
  if (aoa.length === 0) return { rader: [], harRubriker: false };

  // Rubrikrad om "namn" finns bland första radens celler
  const forsta = aoa[0].map((c) => RUBRIK_ALIAS[normalisera(String(c))] ?? null);
  const harRubriker = forsta.includes('namn');
  const kolumner = harRubriker ? forsta : KOPT_LISTA;

  const rader: ImportRad[] = [];
  for (const rad of aoa.slice(harRubriker ? 1 : 0)) {
    const ut: ImportRad = {};
    kolumner.forEach((falt, i) => {
      if (!falt) return;
      const text = cellTillText(rad[i], falt);
      if (text) ut[falt] = text;
    });
    if (ut.namn) rader.push(ut);
  }
  return { rader, harRubriker };
}

/** "Ej intresserad" → ej_intresserad. Okänt → undefined, och statusen lämnas orörd. */
export function statusFranText(t: string | undefined): string | undefined {
  if (!t) return undefined;
  const n = normalisera(t);
  return Object.entries(STATUS_NAMN).find(([kod, namn]) => normalisera(namn) === n || normalisera(kod) === n)?.[0];
}
