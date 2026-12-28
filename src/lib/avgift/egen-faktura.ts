import type { SupabaseClient } from '@supabase/supabase-js';
import { fakturaPdf, lasFaktura } from '@/lib/fakturor/faktura';
import { idag, kandaBetaldagar } from '@/lib/kontering/kontantfaktura';
import { bokforAvgifter, laggInAvgift, transaktionsId, underlagsId } from './bokfor';

/**
 * Årsavgiften: fakturan skickas från Enkla Boksluts eget konto i appen, och
 * läggs då in hos kunden den är ställd till. Betald blir den när vår bank visar
 * betalningen, eller när fakturan markeras som betald. Med kontantmetoden
 * bokförs den först då.
 */

/** Enkla Boksluts eget konto i appen (info@enklabokslut.se). */
export const BYRANS_KONTO = '710fd850-3316-483d-8936-32bd38c36ffb';
const NYCKEL = 'faktura:';

const siffror = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').slice(-10);

async function kundenTill(supabase: SupabaseClient, mejl: string | null | undefined, orgNr: string | null | undefined): Promise<string | null> {
  const { data, error } = await supabase.from('profiles').select('id, email, org_nr').neq('id', BYRANS_KONTO).limit(10000);
  if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`);
  const m = mejl?.trim().toLowerCase();
  const nr = siffror(orgNr);
  return (data.find((p) => m && p.email?.toLowerCase() === m) ?? data.find((p) => nr.length === 10 && siffror(p.org_nr) === nr))?.id ?? null;
}

/** Lägger in fakturan hos kunden. Svarar med kundens id, eller null när det inte är en faktura till en kund. */
export async function laggInEgenFaktura(supabase: SupabaseClient, fakturaId: string, betaldatum: string | null = null): Promise<string | null> {
  const fs = await lasFaktura(supabase, BYRANS_KONTO, fakturaId);
  if (!fs) return null;
  const f = fs.faktura as typeof fs.faktura & { belopp_inkl_moms: number; moms_belopp: number };
  if ((f.dokumenttyp ?? 'faktura') !== 'faktura' || (f.valuta ?? 'SEK') !== 'SEK' || !(Number(f.belopp_inkl_moms) > 0)) return null;
  const userId = await kundenTill(supabase, f.kund_email, f.kund_org_nr);
  if (!userId) return null;
  const nyckel = `${NYCKEL}${fakturaId}`;

  // Ändrad sedan den skickades: den gamla byts mot den nya, om den inte är betald
  const { data: finns, error } = await supabase.from('transaktioner').select('user_id, belopp, moms, datum, uppgifter').eq('id', transaktionsId(nyckel)).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa avgiften: ${error.message}`);
  if (finns && !finns.uppgifter?.betaldatum && (finns.user_id !== userId || Number(finns.belopp) !== Number(f.belopp_inkl_moms)
    || Number(finns.moms ?? 0) !== Number(f.moms_belopp) || finns.datum !== f.faktura_datum
    || finns.uppgifter?.fakturanummer !== f.faktura_nr || finns.uppgifter?.forfallodatum !== f.forfallo_datum)) await taBort(supabase, nyckel);

  await laggInAvgift(supabase, {
    nyckel, userId, fakturanummer: f.faktura_nr, fakturadatum: f.faktura_datum, forfallodatum: f.forfallo_datum, betaldatum,
    belopp: Number(f.belopp_inkl_moms), moms: Number(f.moms_belopp), pdf: () => fakturaPdf(fs),
  });
  return userId;
}

/** Underlaget försvinner med transaktionen och verifikationen. */
async function taBort(supabase: SupabaseClient, nyckel: string) {
  const { data, error } = await supabase.from('bokforing_underlag').delete().eq('id', underlagsId(nyckel)).select('file_path');
  if (error) throw new Error(`Kunde inte ta bort avgiften: ${error.message}`);
  if (data.length) await supabase.storage.from('bokforing-underlag').remove(data.map((u) => u.file_path));
}

/** När en faktura mejlats från appen. Ett fel här får inte stoppa mejlet, som redan gått; nattjobbet lägger inte in den, så felet loggas. */
export async function skickadFaktura(supabase: SupabaseClient, saljare: string, fakturaId: string): Promise<void> {
  if (saljare !== BYRANS_KONTO) return;
  try {
    const userId = await laggInEgenFaktura(supabase, fakturaId);
    if (userId) await bokforAvgifter(supabase, userId);
  } catch (err) {
    console.error('[avgift] fakturan lades inte in hos kunden:', fakturaId, err instanceof Error ? err.message : err);
  }
}

/** Nattjobbet: de obetalda som blivit betalda, ändrats eller raderats i appen sedan de skickades. */
export async function synkaEgnaFakturor(supabase: SupabaseClient): Promise<string[]> {
  const fel: string[] = [];
  const { data, error } = await supabase.from('transaktioner').select('extern_id').eq('uppgifter->>avgift', 'true')
    .like('extern_id', `${NYCKEL}%`).is('uppgifter->>betaldatum', null).limit(1000);
  if (error) throw new Error(`Kunde inte läsa årsavgifterna: ${error.message}`);
  for (const t of data) {
    const id = String(t.extern_id).slice(NYCKEL.length);
    try {
      const { data: f, error: fFel } = await supabase.from('fakturor').select('faktura_nr, status').eq('id', id).maybeSingle();
      if (fFel) throw new Error(fFel.message);
      if (!f) { await taBort(supabase, String(t.extern_id)); continue; }
      const kand = (await kandaBetaldagar(supabase, [{ id, user_id: BYRANS_KONTO, uppgifter: { fakturanummer: f.faktura_nr } }])).get(id);
      await laggInEgenFaktura(supabase, id, kand?.betaldag ?? (f.status === 'betald' ? idag() : null));
    } catch (err) {
      fel.push(`faktura ${id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return fel;
}
