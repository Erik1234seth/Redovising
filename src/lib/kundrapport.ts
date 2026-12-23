import type { SupabaseClient } from '@supabase/supabase-js';
import { arMomsavrakning } from '@/lib/moms/eskd';

/**
 * Kundens rapporter i mobilappen, räknade ur bokföringen (verifikationerna) och
 * med samma regler som startsidans "Året hittills" (@/lib/startsida). Allt ligger
 * per månad, så att appen kan visa månad, kvartal eller år utan att fråga igen.
 *
 * Momsavräkningen mot 2650 räknas inte in i momsen: då blir perioden noll.
 */

export interface Rapportkonto { konto: string; namn: string; slag: 'in' | 'ut'; manader: number[] }
export interface Handelse {
  id: string;
  datum: string;
  text: string;
  belopp: number;
  /** Pengar in eller ut ur firman, annars null (t.ex. en egen insättning). */
  slag: 'in' | 'ut' | null;
}
export interface Kundrapport {
  ar: number;
  /** Åren som har bokföring, nyast först, alltid med innevarande år. */
  arlista: number[];
  konton: Rapportkonto[];
  /** Moms på det kunden sålt och köpt, per månad. */
  moms: { salt: number[]; kopt: number[] };
  handelser: Handelse[];
}

interface Rad { konto: string; kontonamn: string | null; belopp: number | string; borttagen: boolean; tillagd: boolean }
interface Ver { id: string; datum: string; text: string | null; verifikation_rader: Rad[] | null }

const ore = (n: number) => Math.round(n * 100) / 100;
const tolv = () => Array<number>(12).fill(0);

export function raknaKundrapport(ver: Ver[]): Omit<Kundrapport, 'ar' | 'arlista'> {
  const konton = new Map<string, Rapportkonto>();
  const moms = { salt: tolv(), kopt: tolv() };
  const handelser: Handelse[] = [];
  for (const v of ver) {
    const m = Number(v.datum.slice(5, 7)) - 1;
    const rader = (v.verifikation_rader ?? []).filter((r) => !r.borttagen && !r.tillagd);
    const avrakning = arMomsavrakning(rader);
    let resultat = 0;
    let omslutning = 0;
    for (const r of rader) {
      const k = Number(r.konto);
      const b = Number(r.belopp);
      if (b > 0) omslutning += b;
      if (k >= 3000 && k <= 8989) {
        const slag = k <= 3999 ? 'in' : 'ut';
        const rad = konton.get(r.konto) ?? { konto: r.konto, namn: r.kontonamn?.trim() || `Konto ${r.konto}`, slag, manader: tolv() };
        rad.manader[m] += slag === 'in' ? -b : b;
        konton.set(r.konto, rad);
        resultat -= b;
      } else if (!avrakning && k >= 2610 && k <= 2639) moms.salt[m] -= b;
      else if (!avrakning && k >= 2640 && k <= 2649) moms.kopt[m] += b;
    }
    handelser.push({ id: v.id, datum: v.datum, text: v.text?.trim() || 'Bokförd händelse', belopp: ore(omslutning), slag: Math.abs(resultat) < 0.005 ? null : resultat > 0 ? 'in' : 'ut' });
  }
  return {
    konton: [...konton.values()].map((k) => ({ ...k, manader: k.manader.map(ore) })).filter((k) => k.manader.some((x) => x)).sort((a, b) => a.konto.localeCompare(b.konto)),
    moms: { salt: moms.salt.map(ore), kopt: moms.kopt.map(ore) },
    handelser: handelser.reverse(),
  };
}

export async function kundrapport(supabase: SupabaseClient, userId: string, ar: number): Promise<Kundrapport> {
  const kant = (stigande: boolean) => supabase.from('verifikationer').select('datum').eq('user_id', userId).not('datum', 'is', null).order('datum', { ascending: stigande }).limit(1).maybeSingle();
  const [forsta, sista] = await Promise.all([kant(true), kant(false)]);
  if (forsta.error || sista.error) throw new Error((forsta.error ?? sista.error)!.message);
  const i = new Date().getFullYear();
  const tom = Math.max(i, Number(sista.data?.datum.slice(0, 4) ?? i));
  const fran = Math.min(i, Number(forsta.data?.datum.slice(0, 4) ?? i));

  const ver: Ver[] = [];
  for (let n = 0; ; n += 1000) {
    const { data, error } = await supabase.from('verifikationer')
      .select('id, datum, text, verifikation_rader(konto, kontonamn, belopp, borttagen, tillagd)')
      .eq('user_id', userId).gte('datum', `${ar}-01-01`).lte('datum', `${ar}-12-31`).order('datum').order('id').range(n, n + 999);
    if (error) throw new Error(error.message);
    ver.push(...((data ?? []) as Ver[]));
    if ((data ?? []).length < 1000) break;
  }
  return { ar, arlista: Array.from({ length: Math.min(tom - fran + 1, 15) }, (_, n) => tom - n), ...raknaKundrapport(ver) };
}
