/**
 * Frågorna inför bokslutet, så som de ställs och besvaras. Delas av servern,
 * kundens sida och bokslutsfliken — inga importer härifrån till sådant som
 * bara finns på servern.
 */

/** Året vi samlar in uppgifter för: det gångna, och från november det som snart är slut. */
export function bokslutsar(idag = new Date()): number {
  return idag.getMonth() >= 10 ? idag.getFullYear() : idag.getFullYear() - 1;
}

/** Ett svarsfält som visas när kunden valt ett alternativ. */
export interface Falt {
  id: string;
  etikett: string;
  /** Rubriken i sammanfattningen, när etiketten är en uppmaning. */
  kort?: string;
  typ: 'belopp' | 'tal' | 'text' | 'datum' | 'val' | 'fil' | 'rader' | 'intyg';
  hjalp?: string;
  /** "mil", "%" — visas efter ett tal. */
  enhet?: string;
  max?: number;
  alternativ?: string[];
  kolumner?: Kolumn[];
  /** Kolumnerna som multipliceras och summeras under raderna. */
  summera?: [string, string];
  valfri?: boolean;
  /**
   * Var filen hamnar. Utan namn blir den ett vanligt underlag som Flöde läser.
   * Med namn läggs den bland Övriga filer under det namnet och bokförs aldrig.
   */
  arkivnamn?: string;
}

export interface Kolumn { id: string; etikett: string; typ: 'text' | 'tal' | 'belopp' | 'datum' }

export interface Val {
  text: string;
  falt?: Falt[];
  /** Minst ett av de här fälten måste fyllas i. */
  nagonAv?: string[];
}

export interface Bokslutsfraga {
  id: string;
  fraga: string;
  forklaring?: string;
  /** Det vi redan har, så att kunden slipper skicka det igen. */
  kanda?: string[];
  val: Val[];
  /** Till byrån: varför kunden får frågan. Följer aldrig med till kunden. */
  varfor?: string;
}

export type Rad = Record<string, string | number>;
/** Filer är underlagens id. */
export type Varde = string | number | boolean | string[] | Rad[];

export interface Bokslutssvar {
  /** Alternativet kunden valde. */
  val?: string;
  falt?: Record<string, Varde>;
  /** Kundens egen text i stället för ett alternativ. */
  eget?: string;
  vetEj?: true;
}

export interface BesvaradFraga extends Bokslutsfraga { svar: Bokslutssvar | null }

/** Filerna kunden kan skicka. .se, .si och .sie är SIE-filer från ett annat bokföringsprogram. */
export const FILTYPER = /\.(pdf|jpe?g|png|webp|heic|heif|xlsx?|csv|se|si|sie)$/i;

/** Ett fel som kunden ska få läsa. */
export class Svarsfel extends Error {}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RADER = 300;
/** Ören visas bara när det finns några, och då med två decimaler. */
const kr = { format: (n: number) => new Intl.NumberFormat('sv-SE', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n) };

/** "12 000,50" och 12000.5 är samma tal. Null när det inte är ett tal från noll och uppåt. */
export function tal(v: unknown): number | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const t = String(v).replace(/\s|kr$/gi, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n < 1e10 ? Math.round(n * 100) / 100 : null;
}

const arTal = (typ: string) => typ === 'tal' || typ === 'belopp';
const tomt = (v: unknown) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
const arDatum = (v: unknown): v is string => typeof v === 'string' && DATUM.test(v) && !Number.isNaN(Date.parse(v));

function provaFalt(f: Falt, v: unknown): Varde | undefined {
  if (typeof v === 'string') v = v.trim();
  if (f.typ === 'rader' && Array.isArray(v)) v = v.filter((r) => r && typeof r === 'object' && Object.values(r).some((x) => String(x ?? '').trim()));
  if (tomt(v)) return undefined;
  const fel = (vad: string) => new Svarsfel(`${f.etikett} ${vad}`);
  switch (f.typ) {
    case 'belopp':
    case 'tal': {
      const n = tal(v);
      if (n === null || (f.max !== undefined && n > f.max)) throw fel(f.max !== undefined ? `Skriv ett tal mellan 0 och ${f.max}.` : 'Skriv bara siffror.');
      return n;
    }
    case 'datum':
      if (!arDatum(v)) throw fel('Välj ett datum.');
      return v;
    case 'val':
      if (typeof v !== 'string' || !f.alternativ?.includes(v)) throw fel('Välj ett av alternativen.');
      return v;
    case 'intyg':
      return v === true ? true : undefined;
    case 'fil':
      if (!Array.isArray(v)) return undefined;
      return v.filter((x): x is string => typeof x === 'string').slice(0, 30);
    case 'rader':
      if (!Array.isArray(v)) return undefined;
      return (v as Record<string, unknown>[]).slice(0, MAX_RADER).map((r, i) => Object.fromEntries((f.kolumner ?? []).map((k) => {
        const text = String(r[k.id] ?? '').trim();
        const varde = arTal(k.typ) ? tal(text) : k.typ === 'datum' ? (arDatum(text) ? text : null) : text.slice(0, 200) || null;
        if (varde === null) throw new Svarsfel(`Rad ${i + 1}: ${text ? 'kontrollera' : 'fyll i'} ${k.etikett.toLowerCase()}.`);
        return [k.id, varde];
      })));
    default:
      return typeof v === 'string' ? v.slice(0, 4000) : undefined;
  }
}

/**
 * Prövar svaret mot frågan och städar det. Kastar Svarsfel med det kunden ska
 * göra. Körs både på kundens sida och på servern.
 */
export function provaSvar(fraga: Bokslutsfraga, s: Bokslutssvar): Bokslutssvar {
  if (s?.vetEj) return { vetEj: true };
  if (typeof s?.eget === 'string') {
    const eget = s.eget.trim().slice(0, 4000);
    if (!eget) throw new Svarsfel('Skriv ett svar först.');
    return { eget };
  }
  const val = fraga.val.find((v) => v.text === s?.val);
  if (!val) throw new Svarsfel('Välj ett av alternativen.');
  const falt: Record<string, Varde> = {};
  for (const f of val.falt ?? []) {
    const v = provaFalt(f, s.falt?.[f.id]);
    if (v !== undefined) falt[f.id] = v;
  }
  // Efter att alla fält lästs, så att ett skrivfel syns före det som saknas
  if (val.nagonAv && !val.nagonAv.some((id) => falt[id] !== undefined)) {
    throw new Svarsfel(val.falt?.some((f) => f.typ === 'fil' && val.nagonAv!.includes(f.id)) ? 'Ladda upp en fil eller fyll i själv.' : 'Fyll i minst en rad.');
  }
  for (const f of val.falt ?? []) {
    if (f.valfri || val.nagonAv?.includes(f.id) || falt[f.id] !== undefined) continue;
    throw new Svarsfel(f.typ === 'intyg' ? 'Kryssa i försäkran längst ner.' : f.typ === 'fil' ? 'Ladda upp en fil först.' : `Fyll i: ${f.etikett}`);
  }
  return Object.keys(falt).length ? { val: val.text, falt } : { val: val.text };
}

/** Summan av raderna, till exempel antal gånger pris i lagret. */
export function radsumma(f: Falt, rader: Rad[]): number | null {
  if (!f.summera) return null;
  const [a, b] = f.summera;
  return Math.round(rader.reduce((s, r) => s + (tal(r[a]) ?? 0) * (tal(r[b]) ?? 0), 0) * 100) / 100;
}

const visaCell = (k: Kolumn, v: string | number | undefined) => (v === undefined ? '' : arTal(k.typ) ? `${kr.format(Number(v))}${k.typ === 'belopp' ? ' kr' : ''}` : String(v));

export interface Svarsfalt { etikett: string; text?: string; rader?: string[]; filer?: string[] }

/** Fälten i klartext, till byrån och till sammanfattningen på kundens sida. */
export function svaretsFalt(fraga: Bokslutsfraga, s: Bokslutssvar | null): Svarsfalt[] {
  const val = fraga.val.find((v) => v.text === s?.val);
  return (val?.falt ?? []).flatMap((f): Svarsfalt[] => {
    const v = s?.falt?.[f.id];
    const etikett = f.kort ?? f.etikett;
    if (v === undefined) return [];
    if (f.typ === 'fil') return [{ etikett, filer: v as string[] }];
    if (f.typ === 'rader') {
      const rader = v as Rad[];
      const summa = radsumma(f, rader);
      return [{
        etikett,
        rader: [...rader.map((r) => (f.kolumner ?? []).map((k, i) => (i ? `${k.etikett.toLowerCase()} ` : '') + visaCell(k, r[k.id])).join(', ')), ...(summa === null ? [] : [`Totalt ${kr.format(summa)} kr`])],
      }];
    }
    if (f.typ === 'intyg') return [{ etikett }];
    return [{ etikett, text: typeof v === 'number' ? `${kr.format(v)}${f.typ === 'belopp' ? ' kr' : f.enhet ? ` ${f.enhet}` : ''}` : String(v) }];
  });
}

/** Svaret i en rad. */
export function svarKort(s: Bokslutssvar | null): string {
  if (!s) return '';
  return s.vetEj ? 'Vet inte' : s.eget ?? s.val ?? '';
}
