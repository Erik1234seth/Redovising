import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { KODENS_KONTON, KREDITKORT, egetKonto } from './konton';

/**
 * Läser kollegans filer i den här mappen. De används precis som de är: byt
 * filen och pusha, så gäller den nya. Stämmer något inte stoppas läsningen med
 * ett fel som säger vad.
 */

export interface Konto { konto: string; namn: string; beskrivning: string }
export interface Regel { id: string; kategori: string; villkor: string; regel: string; typ: string }
/** En leverantör med byråns instruktion för hur dess fakturor bokförs. */
export interface Leverantorspost { namn: string; nummer: string; land: string; instruktion: string; regler: string[] }

const MAPP = path.join(process.cwd(), 'regelverk');

/** Raderna under rubrikraden, med kolumnen `forsta` först. Tomma kolumner före den hoppas över. */
export function tabell(fil: string, ark: string, forsta: string): string[][] {
  const blad = XLSX.read(fs.readFileSync(path.join(MAPP, fil))).Sheets[ark];
  if (!blad) throw new Error(`regelverk/${fil}: fliken ${ark} saknas`);
  const rader = (XLSX.utils.sheet_to_json(blad, { header: 1, blankrows: false, defval: '' }) as unknown[][]).map((r) => r.map((c) => String(c).replaceAll('\r', '').trim()));
  const start = rader.findIndex((r) => r.includes(forsta));
  if (start < 0) throw new Error(`regelverk/${fil}: kolumnen ${forsta} saknas`);
  const kolumn = rader[start].indexOf(forsta);
  return rader.slice(start + 1).map((r) => r.slice(kolumn)).filter((r) => r[0]);
}

function utanDubbletter(fil: string, nycklar: string[]) {
  const dubbla = nycklar.filter((n, i) => nycklar.indexOf(n) !== i);
  if (dubbla.length) throw new Error(`regelverk/${fil}: ${dubbla.join(', ')} finns två gånger`);
}

function lasKontoplan(): Map<string, Konto> {
  const rader = tabell('kontoplan.xlsx', 'Kontoplan', 'Konto');
  utanDubbletter('kontoplan.xlsx', rader.map((r) => r[0]));
  const plan = new Map(rader.map(([konto, namn, beskrivning]) => [konto, { konto, namn, beskrivning }]));
  const saknas = KODENS_KONTON.filter((k) => !plan.has(k));
  if (saknas.length) throw new Error(`regelverk/kontoplan.xlsx saknar konton som koden använder (konton.ts): ${saknas.join(', ')}`);
  // Momsruta, NE och periodisk sammanställning i filen ska vara desamma som i konton.ts. Fält 50 räknas ur importmomsen.
  for (const [konto, , , falt, ne, ps] of rader) {
    const k = egetKonto(konto);
    if (!k) continue;
    const olika = (falt && falt !== '50' && falt !== (k.ruta ?? '')) || (ne && ne !== k.ne)
      || (ps ?? '') !== (k.ps === 'varor' ? 'PS-vara' : k.ps === 'tjanster' ? 'PS-tjänst' : '');
    if (olika) throw new Error(`Konto ${konto}: momsfält, NE eller PS i kontoplan.xlsx stämmer inte med konton.ts`);
  }
  return plan;
}

function lasRegler(): Regel[] {
  const rader = tabell('regler-lopande.xlsx', 'Regler', 'Regel-ID');
  utanDubbletter('regler-lopande.xlsx', rader.map((r) => r[0]));
  return rader.map(([id, kategori, villkor, regel, typ]) => ({ id, kategori, villkor, regel, typ }));
}

function lasLeverantorer(regler: Regel[]): Leverantorspost[] {
  const rader = tabell('leverantorer.xlsx', 'Leverantörer', 'Leverantör');
  utanDubbletter('leverantorer.xlsx', rader.map((r) => r[0]));
  return rader.map(([namn, nummer, land, instruktion, kopplade]) => {
    if (!instruktion) throw new Error(`regelverk/leverantorer.xlsx: ${namn} saknar instruktion`);
    const ids = kopplade.split(/[,;\s]+/).filter(Boolean);
    const okanda = ids.filter((id) => !regler.some((r) => r.id === id));
    if (okanda.length) throw new Error(`regelverk/leverantorer.xlsx: ${namn} hänvisar till regler som inte finns: ${okanda.join(', ')}`);
    return { namn, nummer, land, instruktion, regler: ids };
  });
}

let sparat: { plan: Map<string, Konto>; regler: Regel[]; leverantorer: Leverantorspost[] } | null = null;
const regelverk = () => {
  if (!sparat) {
    const regler = lasRegler();
    sparat = { plan: lasKontoplan(), regler, leverantorer: lasLeverantorer(regler) };
  }
  return sparat;
};

export const kontoplan = (): Konto[] => [...regelverk().plan.values()];
export const slaUppKonto = (konto: string): Konto | null => regelverk().plan.get(String(konto ?? '').trim()) ?? null;
export const kontonamn = (konto: string): string => slaUppKonto(konto)?.namn ?? '';
export const leverantorer = (): Leverantorspost[] => regelverk().leverantorer;
export const regler = (): Regel[] => regelverk().regler;
export const arRegel = (id: string): boolean => regelverk().regler.some((r) => r.id === id);

/**
 * En prompt i mappen följd av reglerna och kontoplanen. Lika för alla kunder,
 * så att den kan cachas.
 */
export function prompt(fil: 'prompt-flode.md' | 'prompt-kundsvar.md'): string {
  const { plan, regler } = regelverk();
  const text = fs.readFileSync(path.join(MAPP, fil), 'utf8').replaceAll('{{KREDITKORT}}', `${KREDITKORT} ${kontonamn(KREDITKORT)}`);
  return `${text.trim()}

# REGLER
Regel-ID | Kategori | Gäller när | Regel | Regeltyp
${regler.map((r) => [r.id, r.kategori, r.villkor, r.regel, r.typ].join(' | ')).join('\n')}

# KONTOPLAN
Konto | Namn | Beskrivning
${[...plan.values()].map((k) => [k.konto, k.namn, k.beskrivning].join(' | ')).join('\n')}`;
}
