import type { SupabaseClient } from '@supabase/supabase-js';
import { laddaK1Andringar } from './k1-andringar';
import { tolkaBetalsatt, type Betalsatt } from './betalsatt';
import { TRANSAKTION_KOLUMNER, bokfor, planeradeVerifikationer, type ValdKontering } from './kontera';
import { idag, kandaBetaldagar, kontantfaktura } from './kontantfaktura';
import { ersattVerifikationer } from './ersatt';
import { rensaMomsdelar, sammaMoms, tolkaOmvand, type Momsdel, type Omvand } from './momsdelar';

/**
 * Sedan 2026-11-10 bokförs konteringen direkt: Flöde gör verifikationer av
 * de gröna när körningen är klar, och en gul blir verifikation när byrån
 * godkänner den eller väljer konto (`valjKonto`). En omkörning i Flöde
 * ersätter transaktionerna, och verifikationerna försvinner med dem.
 * Momsfilen, huvudboken och NE läser verifikationerna.
 *
 * Det som blir verifikation är byråns val om det finns, annars AI:ns
 * kontering när den är grön. Finns flera förslag (från tiden då två modeller
 * konterade) ska alla vara gröna och överens. Allt annat väntar på granskning.
 *
 * `transaktioner.konterad_at` säger att transaktionen får bokföras. Är den
 * tom (bokföringen ångrad i Kontering) väntar transaktionen tills byrån väljer
 * konto. Cron-jobbet /api/cron/verifikationer kör `bokforForfallna` en gång om
 * dygnet och tar det som inte gick att bokföra direkt.
 */

export const PRELIMINAR_DAGAR = 0;
const DAG = 86_400_000;

/** Dagen konteringen blir verifikation, YYYY-MM-DD. */
export function verifikationFran(preliminarAt: string | null): string | null {
  return preliminarAt ? new Date(new Date(preliminarAt).getTime() + PRELIMINAR_DAGAR * DAG).toISOString().slice(0, 10) : null;
}

interface KonteringRad {
  konto: string | null;
  momssats: number | string | null;
  momsdelar: unknown;
  /** Saknas där den inte valts ur databasen — då jämförs konteringarna utan den. */
  omvand?: string | null;
  /** Betalkontot Flöde angett för just den här betalningen. Saknas där den inte valts ur databasen. */
  motkonto?: string | null;
  omdome: string;
}

export interface SlutligKontering {
  konto: string;
  momssats: number;
  momsdelar: Momsdel[] | null;
  omvand: Omvand | null;
  motkonto: string | null;
  signatur: 'Erik' | 'AI';
}

/** Det som blir verifikation, eller null när transaktionen väntar på granskning. */
export function slutligKontering(vald: ValdKontering | null, konteringar: KonteringRad[]): SlutligKontering | null {
  if (vald?.konto) {
    return {
      konto: vald.konto, momssats: Number(vald.momssats) || 0, momsdelar: rensaMomsdelar(vald.momsdelar),
      omvand: tolkaOmvand(vald.omvand), motkonto: vald.motkonto, signatur: 'Erik',
    };
  }
  const moms = (k: KonteringRad) => ({ momssats: Number(k.momssats), momsdelar: rensaMomsdelar(k.momsdelar), omvand: tolkaOmvand(k.omvand) });
  const [a] = konteringar;
  const gron = konteringar.length >= 1 && konteringar.every((k) => k.omdome === 'gron' && k.konto && k.konto === a.konto
    && sammaMoms(moms(k), moms(a)));
  if (!gron) return null;
  return { konto: a.konto!, ...moms(a), momssats: Number(a.momssats) || 0, motkonto: a.motkonto || null, signatur: 'AI' };
}

type Rad = Parameters<typeof bokfor>[1] & { byrans_kontering: ValdKontering | null; konterad_at: string | null };

/**
 * Gör klara konteringar till verifikationer. Det som redan är bokfört och
 * dubbletter rörs inte.
 *
 * Kontantmetodens fakturor (./kontantfaktura) väntar tills betalningen syns
 * och bokförs då på betaldagen. En som var obetald vid årsskiftet får sin
 * betalning som en egen verifikation när den kommer.
 */
export async function bokforForfallna(
  supabase: SupabaseClient,
  { userId, underlagId, transaktionIds, nu = false }: { userId?: string; underlagId?: string; transaktionIds?: string[]; nu?: boolean } = {},
): Promise<{ bokforda: number; fel: string[] }> {
  // Byråns kontoplan, så att konton den lagt till (t.ex. 2890) går att bokföra
  await laddaK1Andringar(supabase);
  const grans = new Date(Date.now() - PRELIMINAR_DAGAR * DAG).toISOString();
  const rader: Rad[] = [];
  for (let fran = 0; ; fran += 1000) {
    let q = supabase.from('transaktioner').select(`${TRANSAKTION_KOLUMNER}, byrans_kontering, konterad_at`)
      .not('user_id', 'is', null).is('dublett_av', null).is('dublett_orsak', null).not('konterad_at', 'is', null)
      .order('id').range(fran, fran + 999);
    if (!nu) q = q.lte('konterad_at', grans);
    if (userId) q = q.eq('user_id', userId);
    if (underlagId) q = q.eq('underlag_id', underlagId);
    if (transaktionIds) q = q.in('id', transaktionIds);
    const { data, error } = await q;
    if (error) throw new Error(`Kunde inte läsa transaktionerna: ${error.message}`);
    rader.push(...(data ?? []) as unknown as Rad[]);
    if (!data || data.length < 1000) break;
  }

  const res = { bokforda: 0, fel: [] as string[] };
  const betalsatt = new Map<string, Betalsatt | null>();
  const metod = new Map<string, string | null>();
  const dag = idag();
  for (let i = 0; i < rader.length; i += 200) {
    const del = rader.slice(i, i + 200);
    const ids = del.map((t) => t.id);
    const [k, v] = await Promise.all([
      supabase.from('konteringar').select('transaktion_id, konto, motkonto, momssats, momsdelar, omvand, omdome').in('transaktion_id', ids),
      supabase.from('verifikationer').select('transaktion_id, datum, betalning, kalla').in('transaktion_id', ids),
    ]);
    if (k.error ?? v.error) throw new Error((k.error ?? v.error)!.message);
    const verif = (v.data ?? []) as { transaktion_id: string; datum: string | null; betalning: boolean | null; kalla: string }[];

    for (const u of new Set(del.map((t) => t.user_id))) {
      if (betalsatt.has(u)) continue;
      const { data: p } = await supabase.from('profiles').select('har_foretagskonto, redovisningsmetod').eq('id', u).maybeSingle();
      betalsatt.set(u, tolkaBetalsatt(p?.har_foretagskonto ?? null));
      metod.set(u, p?.redovisningsmetod ?? null);
    }
    // Kontantmetodens fakturor bokförs på betaldagen (./kontantfaktura)
    const kontant = del.filter((t) => kontantfaktura(t, metod.get(t.user_id), t.byrans_kontering?.motkonto));
    const betaldagar = kontant.length ? await kandaBetaldagar(supabase, kontant) : new Map<string, string | null>();

    for (const t of del) {
      if (!(Number(t.belopp) > 0)) continue;
      const deras = verif.filter((x) => x.transaktion_id === t.id);
      if (deras.length && !kontantfaktura(t, metod.get(t.user_id), t.byrans_kontering?.motkonto)) continue;
      const slutlig = slutligKontering(t.byrans_kontering, (k.data ?? []).filter((x) => x.transaktion_id === t.id));
      if (!slutlig) continue;
      const bs = betalsatt.get(t.user_id);
      const namn = [t.motpart, t.beskrivning].filter(Boolean).join(', ') || t.id;
      if (!bs) { res.fel.push(`${namn}: kunden saknar betalsätt (Kundkontext)`); continue; }
      const kf = kontantfaktura(t, metod.get(t.user_id), slutlig.motkonto);
      const betalning = kf ? { betaldag: betaldagar.get(t.id) ?? null, idag: dag } : undefined;
      if (deras.length && !betalning) continue;
      try {
        let redan = deras.map((x) => !!x.betalning);
        if (deras.length && kf && betalning) {
          // Bokförd förut: bara det som fattas läggs till, t.ex. betalningen av en faktura som var obetald vid årsskiftet
          const plan = planeradeVerifikationer(t, slutlig.konto, slutlig.momssats, bs, metod.get(t.user_id), slutlig.motkonto ?? undefined, slutlig.momsdelar, slutlig.omvand, betalning);
          const fakturan = deras.find((x) => !x.betalning);
          const planerad = plan.find((x) => !x.betalning);
          if (fakturan && planerad && !planerad.vantar && fakturan.datum !== planerad.datum) {
            // Bokslutsposten på 1500/2440 gjordes, men fakturan visade sig vara betald före årsskiftet
            // (banken kom sent, eller kunden svarade). Den byts — utom när perioden är inlämnad (./ersatt).
            // Andra avvikelser (bokfört innan regeln fanns) rörs inte här.
            if (fakturan.kalla !== 'ai' || fakturan.datum !== kf.arsslut) continue;
            const { ersatta } = await ersattVerifikationer(supabase, t.user_id, [t.id]);
            if (!ersatta) continue;
            redan = [];
          } else if (!plan.some((x) => !x.vantar && !redan.includes(x.betalning))) {
            continue;
          }
        }
        res.bokforda += await bokfor(supabase, t, slutlig.konto, slutlig.momssats, bs, slutlig.signatur, slutlig.motkonto ?? undefined, slutlig.momsdelar, slutlig.omvand, metod.get(t.user_id), { betalning, redan });
      } catch (err) {
        res.fel.push(`${namn}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return res;
}
