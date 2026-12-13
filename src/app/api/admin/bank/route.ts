import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Kundens bank i Flöde: kopplingarna, kontona och alla hämtade
 * banktransaktioner (bank_transaktioner, se `@/lib/bank/sync`), nyast först.
 *
 * GET ?userId= → { kopplad, kopplingar, konton, transaktioner }
 *
 * kopplad är falskt när kunden aldrig kopplat en bank — då är fliken grå.
 */

interface BankKoppling { bank: string; status: string; giltigTill: string | null; senastSynkad: string | null; fel: string | null }
interface BankKonto { hash: string; namn: string; iban: string | null; vald: boolean }
interface BankTransaktion { id: string; konto: string; datum: string; belopp: number; valuta: string; text: string; motpart: string }

const SIDA = 1000;

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId');
  if (!userId) return NextResponse.json({ error: 'userId krävs' }, { status: 400 });
  const supabase = createServerClient();

  const [k, ko] = await Promise.all([
    supabase.from('bank_kopplingar').select('aspsp_name, status, giltig_till, senast_synkad_at, senaste_fel, kopplad_at').eq('user_id', userId).order('kopplad_at', { ascending: false }),
    supabase.from('bank_konton').select('konto_hash, namn, iban, vald').eq('user_id', userId),
  ]);
  const fel = k.error ?? ko.error;
  if (fel) return NextResponse.json({ error: `Kunde inte läsa bankkopplingen: ${fel.message}` }, { status: 500 });

  const kopplingar: BankKoppling[] = (k.data ?? []).map((r) => ({
    bank: r.aspsp_name, status: r.status, giltigTill: r.giltig_till, senastSynkad: r.senast_synkad_at, fel: r.senaste_fel,
  }));
  // Namnet är ofta kontoinnehavarens, lika på alla konton — de sista siffrorna skiljer dem åt
  const konton: BankKonto[] = (ko.data ?? []).map((r) => ({
    hash: r.konto_hash, iban: r.iban, vald: r.vald,
    namn: [r.namn, r.iban ? `··${r.iban.slice(-4)}` : ''].filter(Boolean).join(' ') || 'Konto',
  }));
  if (!kopplingar.length) return NextResponse.json({ kopplad: false, kopplingar, konton, transaktioner: [] });

  const transaktioner: BankTransaktion[] = [];
  for (let fran = 0; ; fran += SIDA) {
    const { data, error } = await supabase.from('bank_transaktioner')
      .select('konto_hash, transaktion_id, bokforingsdag, belopp_ore, valuta, text, motpart')
      .eq('user_id', userId)
      .order('bokforingsdag', { ascending: false })
      .order('transaktion_id')
      .range(fran, fran + SIDA - 1);
    if (error) return NextResponse.json({ error: `Kunde inte läsa banktransaktionerna: ${error.message}` }, { status: 500 });
    for (const r of data ?? []) {
      transaktioner.push({
        id: `${r.konto_hash}:${r.transaktion_id}`, konto: r.konto_hash, datum: r.bokforingsdag ?? '',
        belopp: Number(r.belopp_ore) / 100, valuta: r.valuta ?? 'SEK', text: r.text ?? '', motpart: r.motpart ?? '',
      });
    }
    if ((data ?? []).length < SIDA) break;
  }
  return NextResponse.json({ kopplad: true, kopplingar, konton, transaktioner });
}
