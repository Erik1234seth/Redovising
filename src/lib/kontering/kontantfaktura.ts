import type { SupabaseClient } from '@supabase/supabase-js';
import { KUNDFORDRAN, LEVERANTORSSKULD } from '@regelverk/konton';
import { svenskDag } from '@/lib/dagskassa';
import { STRIPE_KOMMENTAR } from '@/lib/betalningar/matcha';

/**
 * Fakturor vid kontantmetoden (Eriks beslut 2026-12-13).
 *
 * En faktura bokförs när den betalas, inte på fakturadatumet. Betaldagen är
 * underlagets betaldatum, annars dagen på bankraden som betalningsmatchningen
 * kopplat till fakturan (`betalningskopplingar`, se kandaBetaldagar).
 * Finns ingen betaldag väntar fakturan: konteringen är klar men den blir ingen
 * verifikation (`planeradeVerifikationer` ger en verifikation med `vantar`).
 * Förfallodagen räknas aldrig som betaldag — syns inte betalningen när Flöde
 * läst fakturan frågas kunden i appen (@/lib/kundfragor).
 *
 * Är fakturan obetald vid räkenskapsårets slut (31 december) tas den upp i
 * bokslutet: en verifikation på årets sista dag mot 1500 Kundfordringar
 * (försäljning) eller 2440 Leverantörsskulder (köp), och betalningen som en
 * egen verifikation från 1500/2440 mot betalkontot när den kommer.
 *
 * Gäller inte kvitton, kontantfakturor, betalda fakturor, kreditkortsfakturor
 * och kortköp — de är betalda när de skrivs — och inte när byrån valt ett eget
 * betalkonto.
 *
 * Betalar kunden via Stripe drar Stripe sin avgift före utbetalningen. Då
 * bokförs det banken fick på betalkontot och avgiften på 1580. Stripes egen
 * faktura krediterar sedan 1580, så att avgiften bara blir kostnad en gång.
 */

export interface Kontantfaktura {
  fakturadatum: string;
  forfallodatum: string | null;
  /** Räkenskapsårets sista dag (enskild firma: kalenderår). */
  arsslut: string;
  skuldkonto: string;
}

/** Det betalningen vet just nu. Utan den används underlagets betaldatum och dagens datum. */
export interface Betalningslage {
  betaldag: string | null;
  idag: string;
  /** Det Stripe drog före utbetalningen, i kronor. */
  stripeavgift?: number;
}

/** Betalningen av en faktura, så långt den är känd (kandaBetaldagar). */
export interface KandBetalning { betaldag: string | null; stripeavgift: number }

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const datumUr = (v: unknown) => (typeof v === 'string' && DATUM.test(v.trim()) ? v.trim() : null);
/** Underlag som redan är betalda när de skrivs. */
const BETALD_DIREKT = /kontant|kreditkort|kvitto|betald/i;

export function kontantfaktura(
  t: { riktning: 'in' | 'ut'; datum?: string | null; uppgifter: Record<string, unknown> | null },
  metod: string | null | undefined,
  motkontoOverride?: string | null,
): Kontantfaktura | null {
  if (metod !== 'kontantmetoden' || motkontoOverride) return null;
  const u = t.uppgifter ?? {};
  if (u.kreditkort === true) return null;
  const typ = String(u.dokumenttyp ?? '');
  if (!/faktura/i.test(typ) || BETALD_DIREKT.test(typ)) return null;
  const fakturadatum = datumUr(u.fakturadatum) ?? datumUr(t.datum);
  if (!fakturadatum) return null;
  const forfallo = datumUr(u.forfallodatum);
  return {
    fakturadatum,
    forfallodatum: forfallo && forfallo >= fakturadatum ? forfallo : null,
    arsslut: `${fakturadatum.slice(0, 4)}-12-31`,
    skuldkonto: t.riktning === 'ut' ? LEVERANTORSSKULD : KUNDFORDRAN,
  };
}

/** Underlagets eget betaldatum. */
export const underlagetsBetaldatum = (t: { uppgifter: Record<string, unknown> | null }) => datumUr(t.uppgifter?.betaldatum);

export const idag = () => svenskDag(new Date());

type Rad = { id: string; user_id: string; uppgifter: Record<string, unknown> | null };

/** Utkast som inte gått iväg: frågan i dem är inte ställd. */
const EJ_SKICKAD = ['draft', 'discarded', 'failed'];

export interface ObetaldFaktura {
  id: string;
  user_id: string;
  underlag_id: string | null;
  datum: string | null;
  beskrivning: string | null;
  motpart: string | null;
  belopp: number;
  valuta: string | null;
  riktning: 'in' | 'ut';
  tillrackligt: { status: 'tillrackligt' | 'saknar'; saknas: { vad: string; varfor: string }[]; antaganden: string; modell: string } | null;
  fraga_utkast_id: string | null;
  uppgifter: Record<string, unknown> | null;
  kf: Kontantfaktura;
  /** Underlagets betalfråga: utkastet den står i (`bokforing_underlag.betal_fraga_utkast_id`). */
  betalUtkastId: string | null;
  /** Frågan har gått ut i ett skickat mejl. */
  fragad: boolean;
  /** Redan upptagen i bokslutet (1500/2440): bokförd, men betalningen väntar. */
  iBokslutet: boolean;
}

/**
 * Kontantmetodens fakturor som väntar på betalningen: ingen betaldag känd och
 * ingen verifikation — utom bokslutsposten på årets sista dag, där betalningen
 * fortfarande väntar. En faktura som bokförts ändå (för hand, eller innan
 * regeln fanns) räknas inte. Dubbletter räknas inte.
 */
export async function obetaldaFakturor(supabase: SupabaseClient, userId?: string): Promise<ObetaldFaktura[]> {
  let pq = supabase.from('profiles').select('id').eq('redovisningsmetod', 'kontantmetoden');
  if (userId) pq = pq.eq('id', userId);
  const { data: kunder, error: pFel } = await pq;
  if (pFel) throw new Error(pFel.message);
  if (!kunder?.length) return [];

  const kandidater: ObetaldFaktura[] = [];
  for (let i = 0; i < kunder.length; i += 100) {
    for (let fran = 0; ; fran += 1000) {
      const { data, error } = await supabase.from('transaktioner')
        .select('id, user_id, underlag_id, datum, beskrivning, motpart, belopp, valuta, riktning, tillrackligt, fraga_utkast_id, uppgifter, byrans_kontering')
        .in('user_id', kunder.slice(i, i + 100).map((k) => k.id)).is('dublett_av', null).is('dublett_orsak', null)
        .ilike('uppgifter->>dokumenttyp', '%faktura%').order('id').range(fran, fran + 999);
      if (error) throw new Error(error.message);
      for (const t of data ?? []) {
        const kf = kontantfaktura(t as never, 'kontantmetoden', (t.byrans_kontering as { motkonto?: string | null } | null)?.motkonto);
        if (!kf || !(Number(t.belopp) > 0)) continue;
        const { byrans_kontering: _b, ...rad } = t;
        kandidater.push({ ...(rad as unknown as ObetaldFaktura), belopp: Number(t.belopp), kf, betalUtkastId: null, fragad: false, iBokslutet: false });
      }
      if ((data ?? []).length < 1000) break;
    }
  }
  if (!kandidater.length) return [];

  const betaldagar = await kandaBetaldagar(supabase, kandidater);
  let obetalda = kandidater.filter((t) => !betaldagar.get(t.id)?.betaldag);

  const bokforda = new Set<string>();
  for (let i = 0; i < obetalda.length; i += 200) {
    const { data, error } = await supabase.from('verifikationer').select('transaktion_id, datum, betalning')
      .in('transaktion_id', obetalda.slice(i, i + 200).map((t) => t.id));
    if (error) throw new Error(error.message);
    for (const v of data ?? []) {
      const t = obetalda.find((x) => x.id === v.transaktion_id);
      if (!t) continue;
      if (v.betalning || v.datum !== t.kf.arsslut) bokforda.add(t.id);
      else t.iBokslutet = true;
    }
  }
  obetalda = obetalda.filter((t) => !bokforda.has(t.id));

  // Frågad: underlagets betalfråga gick ut i ett skickat mejl
  const underlagIds = [...new Set(obetalda.map((t) => t.underlag_id).filter(Boolean))] as string[];
  const marker = new Map<string, string | null>();
  for (let i = 0; i < underlagIds.length; i += 200) {
    const { data, error } = await supabase.from('bokforing_underlag').select('id, betal_fraga_utkast_id').in('id', underlagIds.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const u of data ?? []) marker.set(u.id, u.betal_fraga_utkast_id);
  }
  const utkastIds = [...new Set([...marker.values()].filter(Boolean))] as string[];
  const { data: utkast, error: uFel } = utkastIds.length
    ? await supabase.from('mejl_utkast').select('id, status').in('id', utkastIds)
    : { data: [] as { id: string; status: string }[], error: null };
  if (uFel) throw new Error(uFel.message);
  const stalld = new Set((utkast ?? []).filter((u) => !EJ_SKICKAD.includes(u.status)).map((u) => u.id));
  return obetalda.map((t) => {
    const betalUtkastId = t.underlag_id ? marker.get(t.underlag_id) ?? null : null;
    return { ...t, betalUtkastId, fragad: !!betalUtkastId && stalld.has(betalUtkastId) };
  });
}

/**
 * Betaldagen för varje transaktion: underlagets betaldatum, annars den
 * matchade bankradens dag. Null när ingen betalning är känd. En delbetald
 * faktura räknas som betald den dag sista delen kom. Ett förslag där bara
 * beloppet stämmer räknas när det är fakturans enda; byrån kan avvisa det
 * under kundens betalningar. Är bankraden Stripes utbetalning följer avgiften
 * de drog med.
 *
 * Kundens egna fakturor från appen matchas som fakturor (`faktura_id`), inte
 * som transaktioner — de hittas på fakturanumret.
 */
export async function kandaBetaldagar(supabase: SupabaseClient, rader: Rad[]): Promise<Map<string, KandBetalning>> {
  const ut = new Map<string, KandBetalning>();
  const okanda: Rad[] = [];
  const daterade: Rad[] = [];
  for (const t of rader) {
    const d = underlagetsBetaldatum(t);
    ut.set(t.id, { betaldag: d, stripeavgift: 0 });
    (d ? daterade : okanda).push(t);
  }

  type K = { faktura_id: string | null; transaktion_id: string | null; bank_datum: string | null; status: string; sakerhet: string; del: string; avvikelse: number | string | null; kommentar: string | null };
  const betalning = (k: K) => k.del === 'betalning' && !!k.bank_datum && k.status !== 'avvisad';
  const saker = (k: K) => k.status === 'bekraftad' || k.sakerhet === 'saker' || k.sakerhet === 'trolig';
  // Bekräftade och säkra kopplingar; annars ett förslag (bara beloppet stämmer) när det är det enda
  const senast = (lista: K[]): KandBetalning | null => {
    const alla = lista.filter(betalning);
    const sakra = alla.filter(saker);
    const valda = sakra.length ? sakra : alla.length === 1 ? alla : [];
    if (!valda.length) return null;
    const avgift = valda.filter((k) => k.kommentar?.includes(STRIPE_KOMMENTAR)).reduce((s, k) => s - Number(k.avvikelse), 0);
    return { betaldag: valda.map((k) => k.bank_datum!).sort().at(-1)!, stripeavgift: Math.max(0, Math.round(avgift * 100) / 100) };
  };

  const kopplingar: K[] = [];
  for (let i = 0; i < rader.length; i += 200) {
    const { data, error } = await supabase.from('betalningskopplingar')
      .select('faktura_id, transaktion_id, bank_datum, status, sakerhet, del, avvikelse, kommentar')
      .in('transaktion_id', rader.slice(i, i + 200).map((t) => t.id));
    if (error) throw new Error(`Kunde inte läsa betalningskopplingarna: ${error.message}`);
    kopplingar.push(...((data ?? []) as K[]));
  }
  for (const t of okanda) {
    const d = senast(kopplingar.filter((k) => k.transaktion_id === t.id));
    if (d) ut.set(t.id, d);
  }
  // Är betaldagen redan känd gäller den, men banken visar vad Stripe drog
  for (const t of daterade) {
    const d = senast(kopplingar.filter((k) => k.transaktion_id === t.id));
    if (d?.stripeavgift) ut.set(t.id, { ...ut.get(t.id)!, stripeavgift: d.stripeavgift });
  }

  // Appens egna fakturor: på fakturanumret
  const kvar = okanda.filter((t) => !ut.get(t.id)?.betaldag && typeof t.uppgifter?.fakturanummer === 'string' && t.uppgifter.fakturanummer.trim());
  for (const userId of new Set(kvar.map((t) => t.user_id))) {
    const deras = kvar.filter((t) => t.user_id === userId);
    const { data: fakturor } = await supabase.from('fakturor').select('id, faktura_nr')
      .eq('user_id', userId).in('faktura_nr', deras.map((t) => String(t.uppgifter!.fakturanummer).trim()));
    if (!fakturor?.length) continue;
    const { data: fk } = await supabase.from('betalningskopplingar')
      .select('faktura_id, transaktion_id, bank_datum, status, sakerhet, del, avvikelse, kommentar').in('faktura_id', fakturor.map((f) => f.id));
    for (const t of deras) {
      const f = fakturor.find((x) => x.faktura_nr === String(t.uppgifter!.fakturanummer).trim());
      const d = f ? senast(((fk ?? []) as K[]).filter((k) => k.faktura_id === f.id)) : null;
      if (d) ut.set(t.id, d);
    }
  }
  return ut;
}
