import type { SupabaseClient } from '@supabase/supabase-js';
import { tolkaBetalsatt } from './betalsatt';
import { ersattVerifikationer } from './ersatt';
import { bokforForfallna } from './preliminar';

/**
 * Affärer med en egen betalväg (`uppgifter.betalt_via`) där en bankrad visade
 * sig vara betalningen. Bankraden bokförs aldrig för sig, så affären måste gå
 * mot kundens vanliga konto. Är den redan bokförd byts verifikationen, utom när
 * perioden är inlämnad (./ersatt). Betalar kunden från båda hållen vet vi inte
 * vilket konto banken är, och då rörs inget.
 */
export async function betaltFranBanken(
  supabase: SupabaseClient, userId: string, rader: { id: string; uppgifter: Record<string, unknown> | null }[],
): Promise<void> {
  if (!rader.length) return;
  const { data: profil } = await supabase.from('profiles').select('har_foretagskonto').eq('id', userId).maybeSingle();
  if (tolkaBetalsatt(profil?.har_foretagskonto) === 'bada') return;
  for (const t of rader) {
    const { betalt_via: _, ...uppgifter } = t.uppgifter ?? {};
    const { error } = await supabase.from('transaktioner').update({ uppgifter }).eq('id', t.id);
    if (error) throw new Error(`Kunde inte byta betalkontot: ${error.message}`);
  }
  const ids = rader.map((t) => t.id);
  await ersattVerifikationer(supabase, userId, ids);
  const { fel } = await bokforForfallna(supabase, { userId, transaktionIds: ids, nu: true });
  if (fel.length) throw new Error(fel.join(' · '));
}
