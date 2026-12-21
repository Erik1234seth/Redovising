/**
 * Periodisk sammanställning — försäljning till företag i andra EU-länder,
 * köpare för köpare, som Skatteverket jämför med köparlandets uppgifter.
 *
 * Underlaget är samma konton som momsdeklarationens ruta 35 (3110 och äldre
 * 3108, varor) och ruta 39 (3120 och äldre 3308, tjänster enligt huvudregeln). Trepartshandel (ruta 38) har
 * inget eget konto i vår kontoplan och kommer därför inte med.
 *
 * Regler (Skatteverket, 2026):
 * - Tjänster redovisas per kalenderkvartal, varor per kalendermånad. Säljer
 *   man båda redovisas varje månad. Varor upp till 500 000 kr per kvartal får
 *   redovisas kvartalsvis efter ansökan.
 * - Senast den 25:e månaden efter perioden i e-tjänsten (den 20:e på papper).
 * - Inget säljs i perioden: ingen sammanställning lämnas.
 * - Hela kronor, minus för kreditnotor. Varje VAT-nummer bara en gång per
 *   period; varor och tjänster till samma köpare står på samma rad.
 *
 * Filen (SKV574008) laddas upp i e-tjänsten Filöverföring:
 *   SKV574008;
 *   SE191212121201;2610;Namn Namnsson;070-1234567;namn@exempel.se
 *   DK31183200;;;3180;
 * Rad 2: eget momsnummer, period (ÅÅMM eller ÅÅ-K), ansvarig person (högst 35
 * tecken), telefon (siffror, bindestreck efter riktnumret, högst 17 tecken) och
 * e-post (frivillig). Köparrader: VAT-nummer med landskod; varor;
 * trepartshandel; tjänster.
 */

import { psKolumn } from '@regelverk/konton';
import { latin1, type Periodtyp } from './eskd';

/** EU-länderna med landskoden som står i VAT-numret — Grekland är EL, inte GR. XI är Nordirland (bara varor). */
export const EU_LAND: Record<string, string> = {
  AT: 'Österrike', BE: 'Belgien', BG: 'Bulgarien', CY: 'Cypern', CZ: 'Tjeckien', DE: 'Tyskland', DK: 'Danmark',
  EE: 'Estland', EL: 'Grekland', ES: 'Spanien', FI: 'Finland', FR: 'Frankrike', HR: 'Kroatien', HU: 'Ungern',
  IE: 'Irland', IT: 'Italien', LT: 'Litauen', LU: 'Luxemburg', LV: 'Lettland', MT: 'Malta', NL: 'Nederländerna',
  PL: 'Polen', PT: 'Portugal', RO: 'Rumänien', SI: 'Slovenien', SK: 'Slovakien', XI: 'Nordirland',
};

/** Versaler, utan mellanslag, punkter och bindestreck, GR → EL. */
export function normaliseraVat(vat: string | null | undefined): string {
  const v = (vat ?? '').toUpperCase().replace(/[\s.\-_/]/g, '');
  return v.startsWith('GR') ? `EL${v.slice(2)}` : v;
}

/** Varför numret inte duger i filen, eller null om det gör det. */
export function vatFel(vat: string): string | null {
  if (!/^[A-Z]{2}[0-9A-Z]{2,12}$/.test(vat)) return 'ser inte ut som ett VAT-nummer (landskod och högst 12 tecken)';
  if (vat.startsWith('SE')) return 'är ett svenskt nummer — försäljning i Sverige ska inte med';
  if (!EU_LAND[vat.slice(0, 2)]) return `${vat.slice(0, 2)} är inget EU-land`;
  return null;
}

interface VerIn {
  id?: string;
  serie: string;
  nummer: string;
  datum: string;
  text: string;
  kundVat?: string | null;
  kundVatKalla?: 'hand' | 'auto' | 'flode' | null;
  kundVatInfo?: string | null;
  motpart?: string | null;
  importerad?: boolean;
  /** Dagen som avgör perioden när den inte är bokföringsdagen. */
  momsdag?: string | null;
  transaktioner: { konto: string; belopp: number; borttagen?: boolean; tillagd?: boolean }[];
}

/** En verifikation med EU-försäljning i perioden. */
export interface PsPost {
  id: string;
  nr: string;
  datum: string;
  text: string;
  /** Köparens namn: Flödes motpart, annars det som står efter "betalad av" i texten. */
  kopare: string;
  vat: string | null;
  /** hand = inskrivet i Rapporter, auto = hittat automatiskt, flode = från transaktionen, namn = samma köpare på en annan verifikation. */
  vatKalla: 'hand' | 'auto' | 'flode' | 'namn' | null;
  /** Verifikationen som numret lånades från, när vatKalla är 'namn'. */
  vatFran?: string;
  /** Den automatiska sökningens källa, eller "ej hittat …". */
  info?: string | null;
  varor: number;
  tjanster: number;
}

/** En rad i filen: en köpare, hela kronor. */
export interface PsRad { vat: string; varor: number; tjanster: number; poster: PsPost[] }

const ore = (n: number) => Math.round(n * 100) / 100;

/** Köparens namn ur verifikationen, för att känna igen samma köpare på flera verifikationer. */
export function kopareFor(v: VerIn): string {
  if (v.motpart?.trim()) return v.motpart.trim();
  const m = v.text.match(/betal(?:ad|d) av\s+(.+)$/i);
  if (m) return m[1].trim();
  // "294633538771 - Försäljning tjänster inom EU": bankens referens och kontots namn, ingen köpare
  const ref = v.text.match(/^(\d{6,})(\s|$)/);
  if (ref) return ref[1];
  return v.text.replace(/\s+[—-]\s.*$/, '').trim();
}

const nyckel = (namn: string) => namn.toLowerCase().replace(/[^a-z0-9åäöæøü]/g, '');

export function periodiskSammanstallning(verifikationer: VerIn[], fran: string, tom: string) {
  // Numret som redan finns för en köpare, så att det bara behöver skrivas in en gång
  const kanda = new Map<string, { vat: string; nr: string }>();
  for (const v of verifikationer) {
    const vat = normaliseraVat(v.kundVat);
    if (!vat || vatFel(vat)) continue;
    const k = nyckel(kopareFor(v));
    if (k && !kanda.has(k)) kanda.set(k, { vat, nr: `${v.serie}${v.nummer}`.trim() || v.datum });
  }

  const poster: PsPost[] = [];
  for (const v of verifikationer) {
    const dag = v.momsdag ?? v.datum;
    if (!dag || dag < fran || dag > tom) continue;
    let varor = 0; let tjanster = 0;
    for (const t of v.transaktioner) {
      if (t.borttagen || t.tillagd) continue;
      const kol = psKolumn(t.konto, !!v.importerad);
      if (kol === 'varor') varor -= t.belopp;
      else if (kol === 'tjanster') tjanster -= t.belopp;
    }
    varor = ore(varor); tjanster = ore(tjanster);
    if (!varor && !tjanster) continue;
    const kopare = kopareFor(v);
    const egen = normaliseraVat(v.kundVat) || null;
    const lanad = !egen ? kanda.get(nyckel(kopare)) : undefined;
    poster.push({
      id: v.id ?? '', nr: `${v.serie}${v.nummer}`.trim(), datum: v.datum, text: v.text, kopare,
      vat: egen ?? lanad?.vat ?? null,
      vatKalla: egen ? (v.kundVatKalla ?? 'hand') : lanad ? 'namn' : null,
      vatFran: lanad?.nr, info: v.kundVatInfo ?? null, varor, tjanster,
    });
  }
  poster.sort((a, b) => a.datum.localeCompare(b.datum));
  // En försäljning och dess annullering i samma period tar ut varandra — då finns inget att fråga om
  for (let i = 0; i < poster.length; i++) {
    const a = poster[i];
    if (a.vat) continue;
    const j = poster.findIndex((b, n) => n !== i && !b.vat && nyckel(b.kopare) === nyckel(a.kopare)
      && ore(b.varor + a.varor) === 0 && ore(b.tjanster + a.tjanster) === 0);
    if (j < 0) continue;
    poster.splice(Math.max(i, j), 1); poster.splice(Math.min(i, j), 1);
    i = Math.min(i, j) - 1;
  }

  const varningar: string[] = [];
  const perVat = new Map<string, PsRad>();
  for (const p of poster) {
    if (!p.vat) continue;
    const fel = vatFel(p.vat);
    if (fel) { varningar.push(`${p.nr || p.datum} ${p.kopare}: ${p.vat} ${fel}`); continue; }
    const rad = perVat.get(p.vat) ?? { vat: p.vat, varor: 0, tjanster: 0, poster: [] };
    rad.varor = ore(rad.varor + p.varor); rad.tjanster = ore(rad.tjanster + p.tjanster);
    rad.poster.push(p);
    perVat.set(p.vat, rad);
  }
  // En försäljning som krediterats helt i samma period har inget att redovisa
  const rader = [...perVat.values()]
    .map((r) => ({ ...r, varor: Math.round(r.varor), tjanster: Math.round(r.tjanster) }))
    .filter((r) => r.varor || r.tjanster)
    .sort((a, b) => a.vat.localeCompare(b.vat));
  const utanVat = poster.filter((p) => !p.vat || vatFel(p.vat));
  if (utanVat.length) varningar.unshift(`${utanVat.length} ${utanVat.length === 1 ? 'försäljning saknar' : 'försäljningar saknar'} köparens VAT-nummer och kommer inte med i filen`);

  const harVaror = rader.some((r) => r.varor);
  const summa = { varor: rader.reduce((s, r) => s + r.varor, 0), tjanster: rader.reduce((s, r) => s + r.tjanster, 0) };
  return { poster, rader, utanVat, varningar, harVaror, summa };
}

const MANAD = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

/** Månaderna eller kvartalen mellan två datum, som sammanställningen lämnas för. */
export function psPerioder(fran: string, tom: string, typ: 'månad' | 'kvartal'): { id: string; namn: string; fran: string; tom: string }[] {
  const ut: { id: string; namn: string; fran: string; tom: string }[] = [];
  const steg = typ === 'kvartal' ? 3 : 1;
  let ar = Number(fran.slice(0, 4));
  let m = Number(fran.slice(5, 7));
  if (typ === 'kvartal') m = Math.floor((m - 1) / 3) * 3 + 1;
  for (;;) {
    const mm = (x: number) => String(x).padStart(2, '0');
    const start = `${ar}-${mm(m)}-01`;
    if (start > tom) break;
    const slutM = m + steg - 1;
    const slut = `${ar}-${mm(slutM)}-${mm(new Date(Date.UTC(ar, slutM, 0)).getUTCDate())}`;
    ut.push({
      id: start, fran: start, tom: slut,
      namn: typ === 'kvartal' ? `Kvartal ${Math.ceil(m / 3)} ${ar}` : `${MANAD[m - 1]} ${ar}`,
    });
    m += steg;
    if (m > 12) { m -= 12; ar++; }
  }
  return ut;
}

/** Periodkoden i filen: ÅÅMM för en månad, ÅÅ-K för ett kvartal. */
export function psPeriodkod(fran: string, typ: Periodtyp): string | null {
  const ar = fran.slice(2, 4);
  const manad = Number(fran.slice(5, 7));
  if (typ === 'månad') return `${ar}${String(manad).padStart(2, '0')}`;
  if (typ === 'kvartal') return `${ar}-${Math.ceil(manad / 3)}`;
  return null;
}

/** Telefonnumret som Skatteverket vill ha det: siffror, bindestreck efter riktnumret eller landskoden. */
export function psTelefon(tel: string | null | undefined): string {
  const t = (tel ?? '').replace(/[^\d+]/g, '');
  if (!t) return '';
  if (t.startsWith('+')) {
    const land = t.startsWith('+46') ? 3 : t.startsWith('+1') ? 2 : 3;
    return `${t.slice(0, land)}-${t.slice(land).replace(/^0/, '')}`.slice(0, 17);
  }
  const rikt = t.startsWith('08') ? 2 : 3;
  return `${t.slice(0, rikt)}-${t.slice(rikt)}`.slice(0, 17);
}

/** Filen till e-tjänsten Filöverföring, i Latin-1 som Skatteverkets övriga filer. */
export function byggPsFil({ momsnr, period, namn, telefon, epost, rader }: {
  momsnr: string; period: string; namn: string; telefon: string; epost?: string | null; rader: PsRad[];
}): { text: string; bytes: Uint8Array<ArrayBuffer> } {
  const ren = (s: string) => s.replace(/[;\r\n]/g, ' ').trim();
  const belopp = (n: number) => (n ? String(n) : '');
  const text = [
    'SKV574008;',
    `${momsnr.replace(/\s/g, '')};${period};${ren(namn).slice(0, 35)};${telefon};${ren(epost ?? '')}`,
    ...rader.map((r) => `${r.vat};${belopp(r.varor)};;${belopp(r.tjanster)};`),
  ].join('\r\n') + '\r\n';
  return { text, bytes: latin1(text) };
}
