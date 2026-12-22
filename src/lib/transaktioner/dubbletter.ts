import type { SupabaseClient } from '@supabase/supabase-js';
import { betaltFranBanken } from '../kontering/betalvag';
import { DAGAR_FORE_FAKTURADATUM, MANADER_EFTER_FORFALLO } from '../betalningar/matcha';

/**
 * Flaggar banktransaktioner som troligen redan finns på annat håll.
 *
 * Samma köp syns ofta två gånger: som kvitto eller faktura som AI:n läst ut,
 * och som dragning på kontot. Utbetalningar från Zettle och Shopify syns i
 * banken men är redan bokförda i dagskassan på 1930. Ingenting raderas — raden
 * får bara dublett_av (den andra transaktionen) eller dublett_orsak (texten om
 * dagskassan), så att den som konterar ser det.
 *
 * Matchningen är belopp, valuta och riktning exakt, och datum inom ett fönster:
 * - ett kvitto: några dagar åt båda håll, eftersom kortköp bokförs på kontot
 *   ett par dagar efter kvittot
 * - en faktura: från en vecka före fakturadatumet till en månad efter
 *   förfallodagen, samma fönster som betalningsmatchningen (../betalningar/matcha).
 *   Närmast betaldagen (betaldatumet, annars förfallodagen) vinner.
 * Visar underlaget betaldatumet räcker fönstret alltid till några dagar efter
 * det, så att en sen betalning ändå kopplas.
 * Varje underlagsrad kan bara matcha en bankrad.
 *
 * Före beloppsmatchningen gäller betalningsmatchningen (../betalningar/kor):
 * betalar en bankrad en inskickad faktura — på fakturanummer, OCR, del av
 * beloppet eller i en annan valuta — pekar den på fakturans transaktion. Den
 * bokförs då aldrig för sig, eftersom fakturan redan är bokförd med sin
 * betalning. Kör därför betalningsmatchningen först.
 *
 * Antogs en matchad affär vara betald privat stämde det inte: banken visar
 * betalningen, och affären bokförs om mot kundens vanliga konto.
 *
 * Allt räknas om varje gång, så en rad som raderats eller lästs om tappar sin
 * flagga.
 */

const MAX_DAGAR = 5;
const PAGE = 1000;

interface Rad {
  id: string;
  kalla: string;
  datum: string | null;
  belopp: number;
  valuta: string;
  riktning: string;
  dublett_av: string | null;
  dublett_orsak: string | null;
  uppgifter: Record<string, unknown> | null;
  bank_konto_hash: string | null;
  bank_transaktion_id: string | null;
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const datumUr = (v: unknown) => (typeof v === 'string' && DATUM.test(v.trim()) ? v.trim() : null);

function plusDagar(d: string, n: number): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

const tidigast = (a: string, b: string) => (a < b ? a : b);
const senast = (a: string, b: string) => (a > b ? a : b);

function plusManader(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + n);
  return x.toISOString().slice(0, 10);
}

/** Datumen en bankrad får ha för att betala underlagsraden, och dagen den helst ska ligga nära. */
function fonster(u: Rad): { fran: string; till: string; mal: string } {
  const uppg = u.uppgifter ?? {};
  const betaldatum = datumUr(uppg.betaldatum);
  let f: { fran: string; till: string; mal: string };
  if (/faktura/i.test(String(uppg.dokumenttyp ?? ''))) {
    const fakturadatum = datumUr(uppg.fakturadatum) ?? u.datum!;
    const ff = datumUr(uppg.forfallodatum);
    const forfallo = ff && ff > fakturadatum ? ff : fakturadatum;
    f = {
      fran: plusDagar(fakturadatum, -DAGAR_FORE_FAKTURADATUM),
      till: plusManader(forfallo, MANADER_EFTER_FORFALLO),
      mal: betaldatum ?? forfallo,
    };
  } else {
    f = { fran: plusDagar(u.datum!, -MAX_DAGAR), till: plusDagar(u.datum!, MAX_DAGAR), mal: betaldatum ?? u.datum! };
  }
  // Betaldatumet på underlaget gäller: banken bokför betalningen samma dag eller några dagar senare
  if (betaldatum) {
    f.fran = tidigast(f.fran, plusDagar(betaldatum, -MAX_DAGAR));
    f.till = senast(f.till, plusDagar(betaldatum, MAX_DAGAR));
  }
  return f;
}

function dagar(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

function sammaBelopp(a: number, b: number) {
  return Math.abs(a - b) < 0.005;
}

async function lasRader(supabase: SupabaseClient, userId: string): Promise<Rad[]> {
  const out: Rad[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transaktioner')
      .select('id, kalla, datum, belopp, valuta, riktning, dublett_av, dublett_orsak, uppgifter, bank_konto_hash, bank_transaktion_id')
      .eq('user_id', userId)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Kunde inte läsa transaktionerna: ${error.message}`);
    for (const r of data ?? []) out.push({ ...r, belopp: Number(r.belopp) } as Rad);
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

/** Bankrader som betalningsmatchningen kopplat till en inskickad faktura: bankraden → fakturans transaktion. */
async function lasBetalningar(supabase: SupabaseClient, userId: string): Promise<Map<string, string>> {
  const ut = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('betalningskopplingar')
      .select('transaktion_id, konto_hash, bank_transaktion_id, status')
      .eq('user_id', userId).not('transaktion_id', 'is', null).neq('status', 'avvisad')
      .order('id').range(from, from + PAGE - 1);
    if (error) throw new Error(`Kunde inte läsa betalningskopplingarna: ${error.message}`);
    for (const k of data ?? []) {
      const nyckel = `${k.konto_hash}|${k.bank_transaktion_id}`;
      // Byråns bekräftade koppling går före en automatisk
      if (!ut.has(nyckel) || k.status === 'bekraftad') ut.set(nyckel, k.transaktion_id as string);
    }
    if ((data ?? []).length < PAGE) break;
  }
  return ut;
}

/** Bankinsättningar som redan är bokförda i en Zettle- eller Shopify-dagskassa. */
async function lasDagskassor(supabase: SupabaseClient, userId: string, fran: string) {
  const { data, error } = await supabase
    .from('verifikationer')
    .select('kalla, datum, verifikation_rader(konto, belopp, borttagen)')
    .eq('user_id', userId)
    .in('kalla', ['zettle', 'shopify'])
    .gte('datum', fran);
  if (error) throw new Error(`Kunde inte läsa dagskassorna: ${error.message}`);

  const out: { kalla: string; datum: string; belopp: number }[] = [];
  for (const v of data ?? []) {
    const rader = (v.verifikation_rader ?? []) as { konto: string; belopp: number; borttagen: boolean }[];
    for (const r of rader) {
      if (r.konto === '1930' && !r.borttagen && Number(r.belopp) > 0 && v.datum) {
        out.push({ kalla: v.kalla, datum: v.datum, belopp: Number(r.belopp) });
      }
    }
  }
  return out;
}

export async function markeraDubbletter(supabase: SupabaseClient, userId: string) {
  const rader = await lasRader(supabase, userId);
  const bank = rader.filter((r) => r.kalla === 'bank' && r.datum).sort((a, b) => a.datum!.localeCompare(b.datum!));
  if (bank.length === 0) return 0;

  const underlag = rader.filter((r) => r.kalla !== 'bank' && r.datum);
  const fonstret = new Map(underlag.map((u) => [u.id, fonster(u)]));
  const upptagna = new Set<string>();
  const onskat = new Map<string, { dublett_av: string | null; dublett_orsak: string | null }>();

  // Bankrader som betalar en inskickad faktura hör till fakturans transaktion
  const betalningar = await lasBetalningar(supabase, userId);
  const finns = new Set(underlag.map((u) => u.id));
  for (const b of bank) {
    const mal = betalningar.get(`${b.bank_konto_hash}|${b.bank_transaktion_id}`);
    if (!mal || !finns.has(mal)) continue;
    onskat.set(b.id, { dublett_av: mal, dublett_orsak: null });
    upptagna.add(mal);
  }

  for (const b of bank) {
    if (onskat.has(b.id)) continue;
    let basta: Rad | null = null;
    let bastaAvstand = Infinity;
    for (const u of underlag) {
      if (upptagna.has(u.id) || u.valuta !== b.valuta || u.riktning !== b.riktning || !sammaBelopp(u.belopp, b.belopp)) continue;
      const f = fonstret.get(u.id)!;
      if (b.datum! < f.fran || b.datum! > f.till) continue;
      const d = dagar(f.mal, b.datum!);
      if (d < bastaAvstand) { basta = u; bastaAvstand = d; }
    }
    if (basta) upptagna.add(basta.id);
    onskat.set(b.id, { dublett_av: basta?.id ?? null, dublett_orsak: null });
  }

  const kassor = await lasDagskassor(supabase, userId, bank[0].datum!);
  const anvandaKassor = new Set<number>();
  for (const b of bank) {
    if (b.riktning !== 'in' || b.valuta !== 'SEK' || onskat.get(b.id)?.dublett_av) continue;
    const i = kassor.findIndex((k, n) => !anvandaKassor.has(n) && sammaBelopp(k.belopp, b.belopp) && dagar(k.datum, b.datum!) <= MAX_DAGAR);
    if (i < 0) continue;
    anvandaKassor.add(i);
    const k = kassor[i];
    onskat.set(b.id, {
      dublett_av: null,
      dublett_orsak: `Redan bokförd i ${k.kalla === 'zettle' ? 'Zettle' : 'Shopify'}-dagskassan ${k.datum}`,
    });
  }

  let andrade = 0;
  for (const b of bank) {
    const ny = onskat.get(b.id)!;
    if (ny.dublett_av === b.dublett_av && ny.dublett_orsak === b.dublett_orsak) continue;
    const { error } = await supabase.from('transaktioner').update(ny).eq('id', b.id);
    if (error) throw new Error(`Kunde inte flagga dubbletter: ${error.message}`);
    andrade++;
  }

  const iBanken = new Set([...onskat.values()].map((o) => o.dublett_av));
  await betaltFranBanken(supabase, userId, underlag.filter((u) => iBanken.has(u.id) && u.uppgifter?.betalt_via));
  return andrade;
}
