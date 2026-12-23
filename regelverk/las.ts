import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import { KODENS_KONTON, KREDITKORT } from './konton';

/**
 * Regelverket: reglerna, kontona och leverantörerna i tabellen `regelverk`
 * (supabase/regelverk.sql), som byrån ändrar på /admin/regelverk och i Flöde.
 * Prompterna ligger som filer i den här mappen, men har en ändrats på Flöde-sidan
 * gäller den senaste texten i tabellen `ai_prompt` (@/lib/flodesprompt).
 *
 * Funktionerna här svarar ur minnet. Den som börjar ett jobb anropar därför
 * `laddaRegelverk` först; glöms det blir det ett fel, aldrig gamla regler.
 */

export interface Konto { konto: string; namn: string; beskrivning: string }
export interface Regel { id: string; kategori: string; villkor: string; regel: string; typ: string }
/** En leverantör med byråns instruktion för hur dess fakturor bokförs. */
export interface Leverantorspost { nyckel: string; namn: string; nummer: string; land: string; instruktion: string; regler: string[] }

/** Prompterna: Flöde, och bokföringen när kunden svarat på en fråga. */
export const FLODESPROMPTER = ['flode', 'kundsvar'] as const;
export type Flodesprompt = (typeof FLODESPROMPTER)[number];

interface Regelverk { plan: Map<string, Konto>; regler: Regel[]; leverantorer: Leverantorspost[]; /** De som ändrats på sidan. */ prompter: Partial<Record<Flodesprompt, string>> }

const MAPP = path.join(process.cwd(), 'regelverk');

/** Ligger på globalThis: filen kan laddas flera gånger i samma process (tsx i scripts/), och då ska alla se samma regler. */
const minne = globalThis as { __regelverk?: { v: Regelverk; at: number } };
/** Så länge räcker det som redan lästs, för funktioner som anropar varandra i samma jobb. */
const FARSKT_MS = 10_000;

/**
 * Läser regelverket ur databasen. En ändring gäller från nästa jobb: med
 * `nytt` läses det alltid om, annars räcker det som lästs de senaste sekunderna.
 */
export async function laddaRegelverk(supabase: SupabaseClient, { nytt = false } = {}): Promise<void> {
  if (!nytt && minne.__regelverk && Date.now() - minne.__regelverk.at < FARSKT_MS) return;
  // Färre än tusen rader; skulle det bli fler stoppas läsningen i stället för att regler tappas
  const [{ data, error }, ...andrade] = await Promise.all([
    supabase.from('regelverk').select('slag, nyckel, data').order('nyckel').limit(1000),
    ...FLODESPROMPTER.map((del) => supabase.from('ai_prompt').select('text').eq('del', del).order('id', { ascending: false }).limit(1).maybeSingle()),
  ]);
  const promptfel = andrade.find((p) => p.error)?.error;
  if (promptfel) throw new Error(`Kunde inte läsa prompterna: ${promptfel.message}`);
  const prompter = Object.fromEntries(FLODESPROMPTER.flatMap((del, i) => (andrade[i].data ? [[del, andrade[i].data!.text as string]] : [])));
  if (error) throw new Error(`Kunde inte läsa regelverket: ${error.message}`);
  if (data.length >= 1000) throw new Error('Regelverket har fler än tusen rader — läsningen i regelverk/las.ts måste byggas ut');
  const av = <T>(slag: string) => data.filter((r) => r.slag === slag).map((r) => ({ nyckel: r.nyckel as string, d: r.data as T }));

  const plan = new Map(av<Omit<Konto, 'konto'>>('konto').map(({ nyckel, d }) => [nyckel, { konto: nyckel, namn: d.namn, beskrivning: d.beskrivning }]));
  const saknas = KODENS_KONTON.filter((k) => !plan.has(k));
  if (saknas.length) throw new Error(`Kontoplanen saknar konton som koden använder (regelverk/konton.ts): ${saknas.join(', ')}`);
  const regler = av<Omit<Regel, 'id'>>('regel').map(({ nyckel, d }) => ({ id: nyckel, kategori: d.kategori, villkor: d.villkor, regel: d.regel, typ: d.typ }));
  if (!regler.length) throw new Error('Regelverket har inga regler');
  const leverantorer = av<Omit<Leverantorspost, 'nyckel'>>('leverantor').map(({ nyckel, d }) => ({ ...d, nyckel })).sort((a, b) => a.namn.localeCompare(b.namn, 'sv'));
  minne.__regelverk = { v: { plan, regler, leverantorer, prompter }, at: Date.now() };
}

function regelverk(): Regelverk {
  if (!minne.__regelverk) throw new Error('Regelverket är inte laddat — anropa laddaRegelverk först');
  return minne.__regelverk.v;
}

export const kontoplan = (): Konto[] => [...regelverk().plan.values()];
export const slaUppKonto = (konto: string): Konto | null => regelverk().plan.get(String(konto ?? '').trim()) ?? null;
export const kontonamn = (konto: string): string => slaUppKonto(konto)?.namn ?? '';
export const leverantorer = (): Leverantorspost[] => regelverk().leverantorer;
export const regler = (): Regel[] => regelverk().regler;
export const arRegel = (id: string): boolean => regelverk().regler.some((r) => r.id === id);

const ifylld = (text: string) => text.replaceAll('\r', '').replaceAll('{{KREDITKORT}}', `${KREDITKORT} ${kontonamn(KREDITKORT)}`).trim();
/** Prompten som den står i mappen, innan någon ändrat den på sidan. */
export const promptIKoden = (del: Flodesprompt): string => ifylld(fs.readFileSync(path.join(MAPP, `prompt-${del}.md`), 'utf8'));

/**
 * En prompt följd av reglerna och kontoplanen. Lika för alla kunder, så att den
 * kan cachas.
 */
export function prompt(del: Flodesprompt): string {
  const { plan, regler, prompter } = regelverk();
  return `${prompter[del] ? ifylld(prompter[del]) : promptIKoden(del)}

# REGLER
Regel-ID | Kategori | Gäller när | Regel | Regeltyp
${regler.map((r) => [r.id, r.kategori, r.villkor, r.regel, r.typ].join(' | ')).join('\n')}

# KONTOPLAN
Konto | Namn | Beskrivning
${[...plan.values()].map((k) => [k.konto, k.namn, k.beskrivning].join(' | ')).join('\n')}`;
}

/** Raderna under rubrikraden i en Excelfil i mappen (kontrollfallen), med kolumnen `forsta` först. Tomma kolumner före den hoppas över. */
export function tabell(fil: string, ark: string, forsta: string): string[][] {
  const blad = XLSX.read(fs.readFileSync(path.join(MAPP, fil))).Sheets[ark];
  if (!blad) throw new Error(`regelverk/${fil}: fliken ${ark} saknas`);
  const rader = (XLSX.utils.sheet_to_json(blad, { header: 1, blankrows: false, defval: '' }) as unknown[][]).map((r) => r.map((c) => String(c).replaceAll('\r', '').trim()));
  const start = rader.findIndex((r) => r.includes(forsta));
  if (start < 0) throw new Error(`regelverk/${fil}: kolumnen ${forsta} saknas`);
  const kolumn = rader[start].indexOf(forsta);
  return rader.slice(start + 1).map((r) => r.slice(kolumn)).filter((r) => r[0]);
}
