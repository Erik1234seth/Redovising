import type { SupabaseClient } from '@supabase/supabase-js';
import { KODENS_KONTON } from '@regelverk/konton';

/**
 * Ändringar i regelverket (tabellen `regelverk`, som AI:n får via
 * regelverk/las.ts). Varje ändring loggas av en trigger i databasen
 * (supabase/regelverk.sql), så här skrivs ingen historik.
 */

export type Slag = 'regel' | 'konto' | 'leverantor';
export const arSlag = (s: unknown): s is Slag => s === 'regel' || s === 'konto' || s === 'leverantor';

export interface RegelData { kategori: string; villkor: string; regel: string; typ: string }
/** falt, ne och ps följde med från kollegans Excelfil och står bara i nedladdningen; koden räknar ut dem själv (regelverk/konton.ts). */
export interface KontoData { namn: string; beskrivning: string; falt: string; ne: string; ps: string }
export interface LeverantorData { namn: string; nummer: string; land: string; instruktion: string; regler: string[] }
type Data = RegelData | KontoData | LeverantorData;

export type Post = { nyckel: string; andradAt: string; /** Koden bokför på kontot: det går inte att ta bort. */ last?: boolean } & (
  | { slag: 'regel'; data: RegelData }
  | { slag: 'konto'; data: KontoData }
  | { slag: 'leverantor'; data: LeverantorData }
);

export interface Handelse { id: number; slag: Slag; nyckel: string; fore: Data | null; efter: Data | null; at: string }

/** Ett fel som ska visas som det är, inte ett tekniskt. */
export class Regelverksfel extends Error {}

const last = (slag: Slag, nyckel: string) => slag === 'konto' && KODENS_KONTON.includes(nyckel);

export async function hamtaRegelverk(supabase: SupabaseClient): Promise<Post[]> {
  const { data, error } = await supabase.from('regelverk').select('slag, nyckel, data, andrad_at').order('nyckel').limit(1000);
  if (error) throw new Error(`Kunde inte läsa regelverket: ${error.message}`);
  return data.map((r) => ({ slag: r.slag, nyckel: r.nyckel, data: r.data, andradAt: r.andrad_at, ...(last(r.slag, r.nyckel) ? { last: true } : {}) }) as Post);
}

export async function hamtaHistorik(supabase: SupabaseClient): Promise<Handelse[]> {
  const { data, error } = await supabase.from('regelverk_historik').select('id, slag, nyckel, fore, efter, created_at').order('id', { ascending: false }).limit(1000);
  if (error) throw new Error(`Kunde inte läsa historiken: ${error.message}`);
  return data.map(({ created_at, ...h }) => ({ ...h, at: created_at }) as Handelse);
}

/** En rad text: regler och konton står en per rad i det AI:n får. */
const rad = (v: unknown) => String(v ?? '').replace(/\s*\n\s*/g, ' ').trim();
const text = (v: unknown) => String(v ?? '').replaceAll('\r', '').trim();

async function kontrollera(supabase: SupabaseClient, slag: Slag, d: Record<string, unknown>): Promise<Data> {
  if (slag === 'regel') {
    const ut = { kategori: rad(d.kategori), villkor: rad(d.villkor), regel: text(d.regel), typ: rad(d.typ) || 'Intern policy' };
    if (!ut.kategori || !ut.villkor || !ut.regel) throw new Regelverksfel('Fyll i kategori, när regeln gäller och vad AI:n ska göra');
    return ut;
  }
  if (slag === 'konto') {
    const ut = { namn: rad(d.namn), beskrivning: rad(d.beskrivning), falt: rad(d.falt), ne: rad(d.ne), ps: rad(d.ps) };
    if (!ut.namn || !ut.beskrivning) throw new Regelverksfel('Fyll i kontots namn och när det ska användas');
    return ut;
  }
  const lista = Array.isArray(d.regler) ? d.regler.map(String) : String(d.regler ?? '').split(/[,;\s]+/);
  const regler = [...new Set(lista.map((r) => r.trim().toUpperCase()).filter(Boolean))];
  const ut = { namn: rad(d.namn), nummer: rad(d.nummer), land: rad(d.land), instruktion: text(d.instruktion), regler };
  if (!ut.namn || !ut.instruktion) throw new Regelverksfel('Fyll i leverantörens namn och hur fakturorna ska bokföras');
  if (regler.length) {
    const { data, error } = await supabase.from('regelverk').select('nyckel').eq('slag', 'regel').in('nyckel', regler);
    if (error) throw new Error(error.message);
    const okanda = regler.filter((r) => !data.some((x) => x.nyckel === r));
    if (okanda.length) throw new Regelverksfel(`${okanda.join(', ')} finns inte bland reglerna`);
  }
  return ut;
}

/** Nästa lediga Regel-ID. Ett borttaget ID används inte igen, för gamla konteringar hänvisar till det. */
export async function nastaRegelId(supabase: SupabaseClient): Promise<string> {
  const [a, b] = await Promise.all([
    supabase.from('regelverk').select('nyckel').eq('slag', 'regel').order('nyckel', { ascending: false }).limit(1),
    supabase.from('regelverk_historik').select('nyckel').eq('slag', 'regel').order('nyckel', { ascending: false }).limit(1),
  ]);
  if (a.error ?? b.error) throw new Error((a.error ?? b.error)!.message);
  const nr = [...a.data!, ...b.data!].map((r) => Number(/^LÖP-(\d+)$/.exec(r.nyckel)?.[1] ?? 0));
  return `LÖP-${String(Math.max(0, ...nr) + 1).padStart(3, '0')}`;
}

async function laggTill(supabase: SupabaseClient, slag: Slag, nyckel: string, data: Data) {
  const { error } = await supabase.from('regelverk').insert({ slag, nyckel, data });
  if (error?.code === '23505') throw new Regelverksfel(`${nyckel} finns redan`);
  if (error) throw new Error(`Kunde inte spara: ${error.message}`);
}

/**
 * Sparar en ändring, eller lägger till en ny när `andradAt` saknas. Har någon
 * annan sparat sedan posten öppnades stoppas det, så att inget skrivs över.
 */
export async function sparaPost(
  supabase: SupabaseClient, slag: Slag, nyckel: string, falt: Record<string, unknown>, andradAt: string | null,
  reserveradNyckel?: string,
): Promise<string> {
  const data = await kontrollera(supabase, slag, falt);
  if (!andradAt) {
    if (slag === 'konto' && !/^[1-8]\d{3}$/.test(nyckel)) throw new Regelverksfel('Kontonumret ska vara fyra siffror och börja på 1–8');
    const ny = slag === 'konto' ? nyckel : slag === 'regel' ? await nastaRegelId(supabase) : reserveradNyckel ?? crypto.randomUUID();
    if (reserveradNyckel && ny !== reserveradNyckel) throw new Regelverksfel('Regel-ID upptaget. Kontrollera raden i admin.');
    await laggTill(supabase, slag, ny, data);
    return ny;
  }
  const { data: rader, error } = await supabase.from('regelverk').update({ data, andrad_at: new Date().toISOString() })
    .eq('slag', slag).eq('nyckel', nyckel).eq('andrad_at', andradAt).select('nyckel');
  if (error) throw new Error(`Kunde inte spara: ${error.message}`);
  if (!rader.length) throw new Regelverksfel('Någon annan har ändrat eller tagit bort den här sedan du öppnade den. Stäng och öppna den igen.');
  return nyckel;
}

export async function taBortPost(supabase: SupabaseClient, slag: Slag, nyckel: string): Promise<void> {
  if (last(slag, nyckel)) throw new Regelverksfel(`${nyckel} används av koden för betalning, moms eller momsrutor och går inte att ta bort`);
  if (slag === 'regel') {
    const { data, error } = await supabase.from('regelverk').select('data').eq('slag', 'leverantor').contains('data', { regler: [nyckel] });
    if (error) throw new Error(error.message);
    if (data.length) throw new Regelverksfel(`${nyckel} är kopplad till ${data.map((l) => (l.data as LeverantorData).namn).join(', ')}. Ta bort den där först.`);
  }
  const { error } = await supabase.from('regelverk').delete().eq('slag', slag).eq('nyckel', nyckel);
  if (error) throw new Error(`Kunde inte ta bort: ${error.message}`);
}

/** Lägger tillbaka texten som gällde före en ändring, även en äldre. Ångrandet blir en egen rad i historiken. */
export async function angra(supabase: SupabaseClient, historikId: number): Promise<void> {
  const { data: h, error } = await supabase.from('regelverk_historik').select('slag, nyckel, fore').eq('id', historikId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!h) throw new Regelverksfel('Ändringen finns inte');
  if (!h.fore) {
    // Att ångra ett tillägg tar bort posten, så det går bara så länge inget ändrats efteråt
    const { count, error: sFel } = await supabase.from('regelverk_historik').select('id', { count: 'exact', head: true })
      .eq('slag', h.slag).eq('nyckel', h.nyckel).gt('id', historikId);
    if (sFel) throw new Error(sFel.message);
    if (count) throw new Regelverksfel('Den har ändrats sedan den lades till. Ta bort den från listan i stället.');
    return taBortPost(supabase, h.slag, h.nyckel);
  }
  const data = await kontrollera(supabase, h.slag, h.fore);
  const { data: finns, error: uFel } = await supabase.from('regelverk').update({ data, andrad_at: new Date().toISOString() })
    .eq('slag', h.slag).eq('nyckel', h.nyckel).select('nyckel');
  if (uFel) throw new Error(`Kunde inte ångra: ${uFel.message}`);
  if (!finns.length) await laggTill(supabase, h.slag, h.nyckel, data);
}
