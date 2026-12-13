import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Kopplar underlag, verifikationer och transaktioner utan konto till kundens
 * konto, när avsändaren går att känna igen: profilens adress, eller en adress
 * som kopplats till kunden för hand (person_aliases).
 *
 * Vid ankomst kopplas filer redan så (@/lib/inmail/profil), men bara om
 * kontot eller kopplingen finns då. Kom filen före — kunden skickade innan hen
 * skapade konto, eller från en adress vi kopplade dagen efter — blev den
 * liggande utan konto. Då såg Flöde och dubblettkollen den inte, medan
 * personkortet, som slår ihop alla adresser, räknade den: Elins SIE-filer
 * (2026-11-23, adressen kopplad 11-24) kom därför in två gånger 2026-12-13.
 *
 * Körs när en adress kopplas och när Flöde hämtar kundlistan.
 * Svarar med hur många rader som kopplades.
 */
export async function kopplaLosaTillKonto(supabase: SupabaseClient): Promise<number> {
  const [{ data: underlag }, { data: verif }, { data: trans }] = await Promise.all([
    supabase.from('bokforing_underlag').select('sender_email').is('user_id', null).not('sender_email', 'is', null),
    supabase.from('verifikationer').select('customer_email').is('user_id', null).not('customer_email', 'is', null),
    supabase.from('transaktioner').select('customer_email').is('user_id', null).not('customer_email', 'is', null),
  ]);
  const adresser = [...new Set([
    ...(underlag ?? []).map((r) => r.sender_email as string),
    ...(verif ?? []).map((r) => r.customer_email as string),
    ...(trans ?? []).map((r) => r.customer_email as string),
  ].map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!adresser.length) return 0;

  const [{ data: profiler }, { data: alias }] = await Promise.all([
    supabase.from('profiles').select('id, email').not('email', 'is', null),
    supabase.from('person_aliases').select('alias_email, user_id').not('user_id', 'is', null),
  ]);
  const konto = new Map<string, string>();
  for (const a of alias ?? []) konto.set((a.alias_email as string).trim().toLowerCase(), a.user_id as string);
  // Profilens egen adress går före en koppling
  for (const p of profiler ?? []) konto.set((p.email as string).trim().toLowerCase(), p.id as string);

  let kopplade = 0;
  for (const adress of adresser) {
    const userId = konto.get(adress);
    if (!userId) continue;
    // Skiftlägesokänt men exakt: _ och % i adressen är inga jokertecken
    const monster = adress.replace(/[\\%_]/g, (t) => `\\${t}`);
    const res = await Promise.all([
      supabase.from('bokforing_underlag').update({ user_id: userId }, { count: 'exact' }).is('user_id', null).ilike('sender_email', monster),
      supabase.from('verifikationer').update({ user_id: userId }, { count: 'exact' }).is('user_id', null).ilike('customer_email', monster),
      supabase.from('transaktioner').update({ user_id: userId }, { count: 'exact' }).is('user_id', null).ilike('customer_email', monster),
    ]);
    for (const r of res) {
      if (r.error) throw new Error(`Kunde inte koppla ${adress}: ${r.error.message}`);
      kopplade += r.count ?? 0;
    }
    console.log(`[koppla-konto] ${adress} → ${userId}`);
  }
  return kopplade;
}
