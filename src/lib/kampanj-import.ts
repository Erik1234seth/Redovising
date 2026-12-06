import type { SupabaseClient } from '@supabase/supabase-js';
import { lasImport } from './ringlista-excel';

/**
 * Läser in mottagare till mejlutskicket från en Excel-fil (se ./kampanj).
 * Används av /api/admin/kampanj. Relativa importer, så att den också går
 * att köra från ett script.
 *
 * Formaten är ringlistans: den köpta listan utan rubriker, eller en fil med
 * rubrikrad var som helst i filen (som segmenteringsfilen 2026-12-06).
 *
 * Hoppar över rader utan giltig mejladress, firmor som frånsagt sig reklam,
 * dubbletter, de som redan finns i utskicket, de som redan är leads eller
 * kunder, och de i ringlistan som sagt nej eller redan fått info.
 * Kunder känns igen på mejl (konto eller abonnemang), personnummer/orgnr
 * och telefon, eftersom de kan ha registrerat sig med en annan adress.
 * Personnummer sparas inte.
 */

export const ARMEJL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;

export interface ImportResultat {
  rader: number;
  nya: number;
  utanMejl: number;
  reklamsparr: number;
  dubbletter: number;
  redanIUtskicket: number;
  redanKand: number;
  ringlistan: number;
}

/** Alla mejladresser (eller annan kolumn) i en tabell, 1 000 rader i taget. */
export async function allaVarden(
  supabase: SupabaseClient, tabell: string, kolumn = 'email',
  filter?: (q: any) => any, // eslint-disable-line @typescript-eslint/no-explicit-any
): Promise<Set<string>> {
  const ut = new Set<string>();
  for (let fran = 0; ; fran += 1000) {
    let q = supabase.from(tabell).select(kolumn).order('id').range(fran, fran + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${tabell}: ${error.message}`);
    for (const r of (data ?? []) as unknown as Record<string, unknown>[]) {
      const v = String(r[kolumn] ?? '').trim().toLowerCase();
      if (v) ut.add(v);
    }
    if (!data || data.length < 1000) return ut;
  }
}

const siffror = (v: unknown) => String(v ?? '').replace(/\D/g, '');
/** Personnummer eller orgnr som tio siffror, så att 19/20 först och bindestreck inte spelar roll */
const pnr = (v: unknown) => { const s = siffror(v); return s.length === 12 ? s.slice(2) : s.length === 10 ? s : ''; };
/** Telefon som de nio sista siffrorna, så att 070… och +4670… blir samma */
const tel = (v: unknown) => { const s = siffror(v); return s.length >= 8 ? s.slice(-9) : ''; };

/** `provkorning` räknar bara, utan att lägga in något. Kastar ett fel med en text som kan visas. */
export async function importeraMottagare(
  supabase: SupabaseClient, fil: ArrayBuffer, { provkorning = false } = {},
): Promise<ImportResultat> {
  let rader;
  try { ({ rader } = lasImport(fil)); }
  catch (e) {
    throw new Error(e instanceof Error && /Kolumnerna|kolumnen/.test(e.message) ? e.message : 'Filen gick inte att läsa. Är det en Excel-fil?');
  }
  if (!rader.length) throw new Error('Hittade inga rader med namn i filen');

  const [iUtskicket, leads, konton, abonnemang, kundOrgnr, kundTel, ringlistan] = await Promise.all([
    allaVarden(supabase, 'kampanj_mottagare'),
    allaVarden(supabase, 'contact_requests'),
    allaVarden(supabase, 'profiles'),
    allaVarden(supabase, 'subscriptions'),
    allaVarden(supabase, 'profiles', 'org_nr'),
    allaVarden(supabase, 'profiles', 'phone'),
    allaVarden(supabase, 'ringlista', 'email', (q) => q.or('status.eq.ej_intresserad,info_skickad_at.not.is.null')),
  ]);
  const kundPnr = new Set([...kundOrgnr].map(pnr).filter(Boolean));
  const kundTelefon = new Set([...kundTel].map(tel).filter(Boolean));
  const arKund = (email: string, r: { personnummer?: string; telefon?: string }) =>
    konton.has(email) || abonnemang.has(email)
    || (!!pnr(r.personnummer) && kundPnr.has(pnr(r.personnummer)))
    || (!!tel(r.telefon) && kundTelefon.has(tel(r.telefon)));

  const nya: Record<string, unknown>[] = [];
  const settIFilen = new Set<string>();
  const res: ImportResultat = { rader: rader.length, nya: 0, utanMejl: 0, reklamsparr: 0, dubbletter: 0, redanIUtskicket: 0, redanKand: 0, ringlistan: 0 };
  for (const r of rader) {
    const email = (r.email ?? '').trim().toLowerCase();
    if (!ARMEJL.test(email)) { res.utanMejl++; continue; }
    if (/frånsagt|fransagt|reklamspärr/i.test(r.reklam ?? '')) { res.reklamsparr++; continue; }
    if (settIFilen.has(email)) { res.dubbletter++; continue; }
    settIFilen.add(email);
    if (iUtskicket.has(email)) { res.redanIUtskicket++; continue; }
    if (leads.has(email) || arKund(email, r)) { res.redanKand++; continue; }
    if (ringlistan.has(email)) { res.ringlistan++; continue; }
    nya.push({ email, namn: r.namn || null, telefon: r.telefon || null, bransch: r.bransch || null, ort: r.ort || null });
  }
  res.nya = nya.length;
  if (provkorning) return res;

  for (let i = 0; i < nya.length; i += 500) {
    const { error } = await supabase.from('kampanj_mottagare').insert(nya.slice(i, i + 500));
    if (error) throw new Error(`Kunde inte lägga in mottagarna (${i} av ${nya.length} gick in): ${error.message}`);
  }
  return res;
}
