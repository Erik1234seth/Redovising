import type { SupabaseClient } from '@supabase/supabase-js';
import type { BokslutData } from '@/lib/admin-types';
import { neBilagan } from '@/lib/ne/las';
import { ingaendeFor } from '@/lib/ne/ingaende';
import { B_FALT, type NeManuellt } from '@/lib/ne/ne';
import type { SparadNe } from '@/lib/ne/forra-aret';
import { sieIngaendeBalans } from '@/lib/sie/ingaende-balans';
import { bokslutsar } from './typer';

/**
 * Tabellen `bokslut`: det som krävs för bokslutet, en rad per kund och
 * räkenskapsår. Förra årets NE-bilaga, lagerlistan och det byrån fyllt i
 * skrivs härifrån. Ingående balans, underskott och avdraget som återförs
 * räknas fram ur det (raknaBokslut) och sparas så att de går att söka på.
 */

interface Rad {
  ar: number;
  forra_ne_underlag_id: string | null; forra_ne_behovs_ej: boolean;
  lager_underlag_id: string | null; lager_behovs_ej: boolean;
  ne_uppgifter: NeManuellt;
  forra_ne: { ne_bilaga: SparadNe | null } | null;
}
const KOLUMNER = 'ar, forra_ne_underlag_id, forra_ne_behovs_ej, lager_underlag_id, lager_behovs_ej, ne_uppgifter, forra_ne:bokforing_underlag!forra_ne_underlag_id(ne_bilaga)';

/** Kundens bokslut, ett per år. */
export async function lasBokslut(supabase: SupabaseClient, userId: string): Promise<Rad[]> {
  const { data, error } = await supabase.from('bokslut').select(KOLUMNER).eq('user_id', userId).order('ar');
  if (error) throw new Error(`Kunde inte läsa bokslutet: ${error.message}`);
  return data as unknown as Rad[];
}

/**
 * Året checklistan visar: det vi samlar in uppgifter för. En kund som börjar
 * mitt i året lämnar bilagan inför årets bokslut, och då visas det.
 */
function checklistansAr(rader: Rad[], idag = new Date()): number {
  const iar = idag.getFullYear();
  return rader.some((r) => r.ar === iar && r.forra_ne_underlag_id) ? iar : bokslutsar(idag);
}

/** Bokslutsfliken: checklistans två filer, NE-bilagorna och det ifyllda per år. */
export function tillBokslutsfliken(rader: Rad[]): Pick<BokslutData, 'manuellt' | 'neUppgifter' | 'forraNe'> {
  const rad = rader.find((r) => r.ar === checklistansAr(rader));
  const punkt = (underlagId: string | null | undefined, behovsEj: boolean | undefined) =>
    (underlagId || behovsEj ? { status: behovsEj ? 'ej' as const : null, underlagId: underlagId ?? null } : undefined);
  const ne = punkt(rad?.forra_ne_underlag_id, rad?.forra_ne_behovs_ej);
  const lager = punkt(rad?.lager_underlag_id, rad?.lager_behovs_ej);
  return {
    manuellt: { ...(ne && { ne }), ...(lager && { lager }) },
    neUppgifter: Object.fromEntries(rader.map((r) => [String(r.ar), r.ne_uppgifter ?? {}])),
    forraNe: Object.fromEntries(rader.flatMap((r) => (r.forra_ne?.ne_bilaga ? [[String(r.ar), r.forra_ne.ne_bilaga]] : []))),
  };
}

async function skriv(supabase: SupabaseClient, userId: string, ar: number, falt: Record<string, unknown>) {
  const { error } = await supabase.from('bokslut').upsert({ user_id: userId, ar, ...falt }, { onConflict: 'user_id,ar' });
  if (error) throw new Error(`Kunde inte spara bokslutet: ${error.message}`);
}

/**
 * Kopplar en fil till checklistan, eller markerar att den inte behövs.
 * NE-bilagan hör till bokslutet året efter det den gäller. Är den oläslig, eller
 * för fel år, läggs den på året checklistan visar så att det syns där.
 */
export async function sparaPunkt(supabase: SupabaseClient, userId: string, punkt: 'ne' | 'lager', { underlagId, behovsEj }: { underlagId?: string | null; behovsEj?: boolean }): Promise<BokslutData['manuellt']> {
  let ar = checklistansAr(await lasBokslut(supabase, userId));
  if (punkt === 'ne' && underlagId) {
    const ne = await neBilagan(supabase, underlagId).catch((err) => {
      console.error('[bokslut] NE-bilagan', underlagId, err instanceof Error ? err.message : err);
      return null;
    });
    if (ne && 'ar' in ne && [bokslutsar(), new Date().getFullYear()].includes(ne.ar + 1)) ar = ne.ar + 1;
  }
  const kol = punkt === 'ne' ? 'forra_ne' : 'lager';
  await skriv(supabase, userId, ar, {
    ...(underlagId !== undefined && { [`${kol}_underlag_id`]: underlagId }),
    // En uppladdad fil behövs, även om punkten var avbockad
    ...((behovsEj !== undefined || underlagId) && { [`${kol}_behovs_ej`]: behovsEj ?? false }),
  });
  await raknaBokslut(supabase, userId, ar);
  return tillBokslutsfliken(await lasBokslut(supabase, userId)).manuellt;
}

/** Det byrån fyllt i till NE-bilagan ersätter det som fanns för året. */
export async function sparaNeUppgifter(supabase: SupabaseClient, userId: string, ar: number, data: NeManuellt): Promise<void> {
  await skriv(supabase, userId, ar, { ne_uppgifter: data });
  await raknaBokslut(supabase, userId, ar);
}

/** Räknar fram ingående balans, underskott och återfört avdrag för året och sparar dem. Skapar raden om den saknas. */
export async function raknaBokslut(supabase: SupabaseClient, userId: string, ar: number): Promise<void> {
  const [{ data: profil, error }, { data: alias, error: aFel }, rader] = await Promise.all([
    supabase.from('profiles').select('email, org_nr').eq('id', userId).maybeSingle(),
    supabase.from('person_aliases').select('alias_email').eq('user_id', userId),
    lasBokslut(supabase, userId),
  ]);
  if (error ?? aFel) throw new Error(`Kunde inte läsa kunden: ${(error ?? aFel)!.message}`);
  if (!profil) return;
  const emails = [...new Set([profil.email, ...(alias ?? []).map((a) => a.alias_email)].filter(Boolean).map((e) => String(e).trim().toLowerCase()))];
  const rad = rader.find((r) => r.ar === ar);
  const [sie, forraNe] = await Promise.all([
    sieIngaendeBalans(supabase, { userIds: [userId], emails }),
    rad?.forra_ne?.ne_bilaga ?? (rad?.forra_ne_underlag_id ? neBilagan(supabase, rad.forra_ne_underlag_id) : null),
  ]);
  const manuellt = rad?.ne_uppgifter ?? {};
  const { ib, kalla, skattAuto } = ingaendeFor(ar, { manuellt, forraNe, sie: sie[String(ar)], orgNr: profil.org_nr });
  await skriv(supabase, userId, ar, {
    ingaende_balans: kalla ? Object.fromEntries(B_FALT.flatMap((f) => (ib[f.kod] ? [[f.rad, ib[f.kod]]] : []))) : null,
    ib_kalla: kalla,
    underskott: manuellt.r24 ?? skattAuto.r24 ?? null,
    aterfort_avdrag: manuellt.r40 ?? skattAuto.r40 ?? null,
    raknad_at: new Date().toISOString(),
  });
}

/** Alla kunders aktuella bokslut. Körs varje natt, så att nya kunder och SIE-filer kommer med. */
export async function raknaAllaBokslut(supabase: SupabaseClient): Promise<{ antal: number; fel: string[] }> {
  const { data, error } = await supabase.from('profiles').select('id').in('subscription_status', ['active', 'invoice', 'past_due', 'trialing']).limit(1000);
  if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`);
  const fel: string[] = [];
  const ko = data.map((p) => p.id as string);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let id = ko.shift(); id; id = ko.shift()) {
      await raknaBokslut(supabase, id, bokslutsar()).catch((err) => { fel.push(`bokslut ${id}: ${err instanceof Error ? err.message : String(err)}`); });
    }
  }));
  return { antal: data.length, fel };
}
