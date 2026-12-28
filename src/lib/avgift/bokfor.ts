import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AVGIFTSKONTO } from '@regelverk/konton';
import { matchaBetalningar } from '@/lib/betalningar/kor';
import { tolkaBetalsatt } from '@/lib/kontering/betalsatt';
import { ersattVerifikationer } from '@/lib/kontering/ersatt';
import { bokforForfallna } from '@/lib/kontering/preliminar';
import { markeraDubbletter } from '@/lib/transaktioner/dubbletter';

/**
 * Vår egen avgift i kundens bokföring, utan AI.
 *
 * Fakturan sparas bland kundens underlag (source 'avgift') med en transaktion
 * och en grön kontering, och bokförs sedan med samma kod som Flöde: momsen,
 * kontantmetoden, betalkontot och matchningen mot banken blir som för alla
 * andra köp. Flöde läser aldrig filen (omgang/prov.ts).
 *
 * Samma avgift läggs bara in en gång: underlagets och transaktionens id räknas
 * ut ur fakturans id, så databasen säger nej till en andra.
 *
 *   ./stripe        månadsavgifterna, betalda i Stripe
 *   ./egen-faktura  årsfakturorna vi skickar från vårt eget konto i appen
 */

export const AVGIFT = 'avgift';
const BUCKET = 'bokforing-underlag';
const DAG = 86_400_000;

/** Ett uuid som alltid blir detsamma för samma text. */
function fastId(text: string): string {
  const h = createHash('sha1').update(text).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const underlagsId = (nyckel: string) => fastId(`avgift-underlag|${nyckel}`);
export const transaktionsId = (nyckel: string) => fastId(`avgift-transaktion|${nyckel}`);

export interface Avgift {
  /** Fakturans eller återbetalningens id hos källan, t.ex. "stripe:in_123". */
  nyckel: string;
  userId: string;
  fakturanummer: string;
  fakturadatum: string;
  forfallodatum: string | null;
  /** Null när fakturan inte är betald än. */
  betaldatum: string | null;
  belopp: number;
  moms: number;
  pdf: () => Promise<Buffer>;
  /** Återbetalning av en avgift som redan är inlagd: nyckeln till den. */
  aterbetalningAv?: string;
}

/** Lägger in avgiften. Bokför inget (bokforAvgifter). Svarar false när den redan fanns och inget ändrades. */
export async function laggInAvgift(supabase: SupabaseClient, a: Avgift): Promise<boolean> {
  const id = transaktionsId(a.nyckel);
  const { data: finns, error: fFel } = await supabase.from('transaktioner').select('uppgifter').eq('id', id).maybeSingle();
  if (fFel) throw new Error(`Kunde inte läsa avgiften: ${fFel.message}`);
  if (finns) {
    if (!a.betaldatum || finns.uppgifter?.betaldatum) return false;
    const { error } = await supabase.from('transaktioner').update({ uppgifter: { ...finns.uppgifter, betaldatum: a.betaldatum } }).eq('id', id);
    if (error) throw new Error(`Kunde inte spara betaldagen: ${error.message}`);
    await ersattVerifikationer(supabase, a.userId, [id]); // bokförd med en antagen betaldag (faktureringsmetoden)
    return true;
  }

  const { data: profil, error: pFel } = await supabase.from('profiles').select('email').eq('id', a.userId).single();
  if (pFel) throw new Error(`Kunde inte läsa kunden: ${pFel.message}`);
  const nu = new Date().toISOString();
  const underlagId = underlagsId(a.aterbetalningAv ?? a.nyckel);

  if (!a.aterbetalningAv) {
    const pdf = await a.pdf();
    const path = `${a.userId}/avgift/${underlagId}.pdf`;
    const { error: upFel } = await supabase.storage.from(BUCKET).upload(path, pdf, { contentType: 'application/pdf', upsert: true });
    if (upFel) throw new Error(`Kunde inte spara fakturan: ${upFel.message}`);
    const namn = `Faktura ${a.fakturanummer} från Enkla Bokslut`;
    const { error } = await supabase.from('bokforing_underlag').upsert({
      id: underlagId, user_id: a.userId, file_name: `${namn}.pdf`, namn, file_path: path, file_size: pdf.length, mime_type: 'application/pdf',
      source: AVGIFT, sortering: 'underlag', sortering_orsak: 'Vår avgift', sortering_at: nu, komprimerad_at: nu, flode_at: nu, transaktioner_antal: 1,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(`Kunde inte spara underlaget: ${error.message}`);
  }

  const { error } = await supabase.from('transaktioner').upsert({
    id, user_id: a.userId, customer_email: profil.email, underlag_id: underlagId, radnr: a.aterbetalningAv ? 2 : 1, extern_id: a.nyckel, kalla: 'ai', modell: AVGIFT,
    datum: a.fakturadatum, motpart: 'Enkla Bokslut AB',
    beskrivning: `${a.aterbetalningAv ? 'Återbetalning av redovisningstjänst' : 'Redovisningstjänst'}, faktura ${a.fakturanummer}`,
    belopp: a.belopp, moms: a.moms || null, valuta: 'SEK', riktning: a.aterbetalningAv ? 'in' : 'ut',
    uppgifter: {
      avgift: true, dokumenttyp: a.aterbetalningAv ? 'återbetalning' : 'faktura', fakturanummer: a.fakturanummer,
      fakturadatum: a.fakturadatum, forfallodatum: a.forfallodatum, betaldatum: a.betaldatum,
    },
    tillrackligt: { status: 'tillrackligt', saknas: [], antaganden: '', modell: AVGIFT },
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error(`Kunde inte spara avgiften: ${error.message}`);
  return true;
}

interface Rad { id: string; moms: number | null; konterad_at: string | null; uppgifter: Record<string, unknown> | null }

/**
 * Bokför kundens avgifter. De väntar tills momsperiod, redovisningsmetod och
 * betalsätt är ifyllda på kunden, och en faktura med kontantmetoden tills den
 * är betald. Det som redan är bokfört görs om bara när betalvägen ändrats.
 */
export async function bokforAvgifter(supabase: SupabaseClient, userId: string): Promise<{ bokforda: number; fel: string[] }> {
  const tomt = { bokforda: 0, fel: [] };
  const { data: p, error: pFel } = await supabase.from('profiles').select('moms_period, redovisningsmetod, har_foretagskonto').eq('id', userId).single();
  if (pFel) throw new Error(`Kunde inte läsa kunden: ${pFel.message}`);
  const betalsatt = tolkaBetalsatt(p.har_foretagskonto);
  if (!p.moms_period || !p.redovisningsmetod || !betalsatt) return tomt;

  const las = async () => {
    const { data, error } = await supabase.from('transaktioner').select('id, moms, konterad_at, uppgifter')
      .eq('user_id', userId).eq('uppgifter->>avgift', 'true').order('datum').limit(1000);
    if (error) throw new Error(`Kunde inte läsa avgifterna: ${error.message}`);
    return data as Rad[];
  };
  let rader = await las();
  if (!rader.length) return tomt;

  // Bara de som aldrig konterats: har byrån ångrat eller ändrat en gäller det
  const { data: har, error: hFel } = await supabase.from('konteringar').select('transaktion_id').in('transaktion_id', rader.map((r) => r.id));
  if (hFel) throw new Error(`Kunde inte läsa konteringarna: ${hFel.message}`);
  const konterade = new Set(har.map((k) => k.transaktion_id));
  const nya = rader.filter((r) => !konterade.has(r.id));
  if (nya.length) {
    const nu = new Date().toISOString();
    const { error } = await supabase.from('konteringar').upsert(nya.map((r) => ({
      transaktion_id: r.id, user_id: userId, modell: AVGIFT, konto: AVGIFTSKONTO,
      momssats: p.moms_period === 'ingen-moms' || !r.moms ? 0 : 25,
      motivering: p.moms_period === 'ingen-moms' ? 'Vår avgift. Kunden redovisar inte moms, så momsen ingår i kostnaden.' : 'Vår avgift för redovisningen.',
      granskning: { status: 'Godkänd', svarade: AVGIFT }, flaggor: [], regler: [], omdome: 'gron',
    })), { onConflict: 'transaktion_id,modell', ignoreDuplicates: true });
    if (error) throw new Error(`Kunde inte spara konteringarna: ${error.message}`);
    const { error: tFel } = await supabase.from('transaktioner').update({ konterad_at: nu }).in('id', nya.map((r) => r.id)).is('konterad_at', null);
    if (tFel) throw new Error(`Kunde inte spara konteringarna: ${tFel.message}`);
    await matchaBetalningar(supabase, userId);
    await markeraDubbletter(supabase, userId);
    rader = await las();
  }

  if (betalsatt === 'foretagskonto') {
    const bytta = await sattBetalvag(supabase, userId, rader);
    if (bytta.length) await ersattVerifikationer(supabase, userId, bytta);
  }
  return bokforForfallna(supabase, { userId, transaktionIds: rader.map((r) => r.id), nu: true });
}

/** Så lång tid kan det ta innan ett kortköp syns på kontot. */
const BANKDAGAR = 7;

/**
 * Kunden har företagskonto, men betalade kanske oss med sitt privata kort. Är
 * banken kopplad och dragningen inte syns där var det privat (2017). En avgift
 * utanför dagarna banken täcker följer den närmaste som går att avgöra.
 * Svarar med de avgifter som bytt betalväg.
 */
async function sattBetalvag(supabase: SupabaseClient, userId: string, rader: Rad[]): Promise<string[]> {
  const kant = (stigande: boolean) => supabase.from('transaktioner').select('datum').eq('user_id', userId).eq('kalla', 'bank')
    .not('datum', 'is', null).order('datum', { ascending: stigande }).limit(1).maybeSingle();
  const [forsta, sista, traffar] = await Promise.all([
    kant(true), kant(false),
    supabase.from('transaktioner').select('dublett_av').eq('user_id', userId).eq('kalla', 'bank').in('dublett_av', rader.map((r) => r.id)),
  ]);
  const fel = forsta.error ?? sista.error ?? traffar.error;
  if (fel) throw new Error(`Kunde inte läsa bankraderna: ${fel.message}`);
  if (!forsta.data || !sista.data) return [];
  const iBanken = new Set((traffar.data ?? []).map((b) => b.dublett_av));
  const fran = Date.parse(forsta.data.datum);
  const till = Date.parse(sista.data.datum) - BANKDAGAR * DAG;

  const betalda = rader.filter((r) => r.uppgifter?.betaldatum).map((r) => {
    const dag = Date.parse(String(r.uppgifter!.betaldatum));
    return { r, dag, privat: iBanken.has(r.id) ? false : dag >= fran && dag <= till ? true : null };
  });
  const avgjorda = betalda.filter((b) => b.privat !== null);
  if (!avgjorda.length) return [];
  const bytta: string[] = [];
  for (const b of betalda) {
    const privat = b.privat ?? avgjorda.reduce((n, x) => (Math.abs(x.dag - b.dag) < Math.abs(n.dag - b.dag) ? x : n)).privat;
    const { betalt_via: nuvarande, ...uppgifter } = b.r.uppgifter!;
    if (privat === (nuvarande === 'privat')) continue;
    const { error } = await supabase.from('transaktioner').update({ uppgifter: privat ? { ...uppgifter, betalt_via: 'privat' } : uppgifter }).eq('id', b.r.id);
    if (error) throw new Error(`Kunde inte spara betalvägen: ${error.message}`);
    bytta.push(b.r.id);
  }
  return bytta;
}

/** Alla kunder som har en avgift inlagd. */
export async function kunderMedAvgift(supabase: SupabaseClient): Promise<string[]> {
  const ut = new Set<string>();
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await supabase.from('bokforing_underlag').select('user_id').eq('source', AVGIFT).order('id').range(fran, fran + 999);
    if (error) throw new Error(`Kunde inte läsa avgifterna: ${error.message}`);
    for (const u of data) ut.add(u.user_id);
    if (data.length < 1000) return [...ut];
  }
}
