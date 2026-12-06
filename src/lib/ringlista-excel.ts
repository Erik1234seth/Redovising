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
  // Segmenteringsfilen till mejlutskicket (2026-12-06): "Företagsnamn" är personens namn, "Efternamn, Förnamn"
  företagsnamn: 'namn', foretagsnamn: 'namn', peorgnr: 'personnummer', orgnr: 'personnummer', startdatum: 'registrerad',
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

// Exportens kolumner i ordning, för en exporterad fil där rubrikraden tagits bort
const EXPORT_UTAN_RUBRIKER: (Falt | null)[] = KOLUMNER.map((k) => (k.falt === 'info_skickad_at' || k.falt === 'updated_at' ? null : k.falt));

const ARTELEFON = (t: string) => /^[0-9 +\-()]*$/.test(t) && t.replace(/\D/g, '').length >= 7;
const ARPOSTNR = (t: string) => /^\d{3} ?\d{2}$/.test(t);

/**
 * Andel rader där telefon- och postnummerkolumnen ser ut som just det.
 * Används för att avgöra kolumnerna i en fil utan rubriker och för att
 * stoppa en fil där kolumnerna hamnat fel.
 */
function passning(aoa: unknown[][], kolumner: (Falt | null)[]): number | null {
  const iTel = kolumner.indexOf('telefon'), iPost = kolumner.indexOf('postnr');
  let provade = 0, ratt = 0;
  for (const rad of aoa) {
    for (const [i, test, falt] of [[iTel, ARTELEFON, 'telefon'], [iPost, ARPOSTNR, 'postnr']] as const) {
      if (i < 0) continue;
      const t = cellTillText(rad[i], falt);
      if (!t) continue;
      provade++;
      if (test(t)) ratt++;
    }
  }
  return provade ? ratt / provade : null; // null = inget att pröva
}

/**
 * Läser första fliken. Kolumnerna avgörs av rubrikraden om den finns (var
 * som helst i filen, ifall den sorterats in bland raderna). Utan rubriker
 * känns formatet igen på innehållet: exportens ordning eller köpta listans.
 * Kastar ett fel om kolumnerna inte går att känna igen — hellre det än att
 * adresser hamnar i telefonfältet.
 *
 * kanTaBort är sant för exportens format: då är filen hela listan, och
 * firmor som saknas i den har tagits bort med flit. Köpta listans format är
 * bara nya firmor.
 */
export function lasImport(fil: ArrayBuffer): { rader: ImportRad[]; kanTaBort: boolean } {
  const wb = XLSX.read(fil, { type: 'array', cellDates: true });
  const ark = wb.Sheets[wb.SheetNames[0]];
  if (!ark) throw new Error('Filen har ingen flik');
  const alla = XLSX.utils.sheet_to_json<unknown[]>(ark, { header: 1, defval: '', raw: true });

  // Står samma fält i flera kolumner (Bransch_1, Bransch_2, Bransch_3) gäller den första
  const somRubriker = (rad: unknown[]) => rad.map((c) => RUBRIK_ALIAS[normalisera(String(c))] ?? null)
    .map((f, i, alla) => (f && alla.indexOf(f) === i ? f : null));
  const arRubrikrad = (rad: unknown[]) => { const r = somRubriker(rad); return r.includes('namn') && r.filter(Boolean).length >= 2; };
  const rubrikrad = alla.find(arRubrikrad);
  const aoa = alla.filter((r) => !arRubrikrad(r) && r.some((c) => String(c ?? '').trim()));
  if (aoa.length === 0) return { rader: [], kanTaBort: false };

  let kolumner: (Falt | null)[];
  let kanTaBort: boolean;
  if (rubrikrad) {
    kolumner = somRubriker(rubrikrad);
    kanTaBort = true;
  } else {
    const exp = passning(aoa, EXPORT_UTAN_RUBRIKER) ?? 0, kopt = passning(aoa, KOPT_LISTA) ?? 0;
    if (exp >= 0.9 && exp >= kopt) { kolumner = EXPORT_UTAN_RUBRIKER; kanTaBort = true; }
    else if (kopt >= 0.9) { kolumner = KOPT_LISTA; kanTaBort = false; }
    else throw new Error('Kolumnerna i filen gick inte att känna igen. Exportera listan på nytt och behåll rubrikraden överst.');
  }
  if ((passning(aoa, kolumner) ?? 1) < 0.9) {
    throw new Error('Telefon- eller postnummerkolumnen innehåller något annat än telefonnummer och postnummer. Kontrollera att rubrikerna står över rätt kolumner.');
  }

  const rader: ImportRad[] = [];
  for (const rad of aoa) {
    const ut: ImportRad = {};
    kolumner.forEach((falt, i) => {
      if (!falt) return;
      const text = cellTillText(rad[i], falt);
      if (text) ut[falt] = text;
    });
    if (ut.namn) rader.push(ut);
  }
  return { rader, kanTaBort };
}

/** "Ej intresserad" → ej_intresserad. Okänt → undefined, och statusen lämnas orörd. */
export function statusFranText(t: string | undefined): string | undefined {
  if (!t) return undefined;
  const n = normalisera(t);
  return Object.entries(STATUS_NAMN).find(([kod, namn]) => normalisera(namn) === n || normalisera(kod) === n)?.[0];
}
