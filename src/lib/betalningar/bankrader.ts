import type { SupabaseClient } from '@supabase/supabase-js';
import { APPDATA, appdataKalla } from '@/lib/underlag/appdata';

/**
 * Bankraderna som hör till kundens transaktioner, för Flöde. Läser bara
 * kopplingarna som redan finns — ingen ny matchning görs här:
 * - bankraden pekar på transaktionen (dublett_av, ../transaktioner/dubbletter)
 * - bankraden betalar fakturan (betalningskopplingar, ./kor), inskickad eller
 *   kundens egen från appen
 * - bankraden är själv bokförd
 */

export interface Banktransaktion {
  id: string;
  datum: string;
  /** Med tecken: positivt in på kontot, negativt ut. */
  belopp: number;
  valuta: string;
  text: string;
  motpart: string;
  konto: string | null;
  /** Betalningsmatchningen är inte säker: ett förslag som byrån inte bekräftat. */
  osaker: boolean;
  /** Raden betalar fakturan enligt betalningsmatchningen, och dagen är fakturans betaldag. */
  betalar: boolean;
  /** Matchningens förklaring, t.ex. att Stripe dragit sin avgift. */
  kommentar: string;
}

const SIDA = 1000;

async function allaSidor<T>(hamta: (fran: number, till: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const ut: T[] = [];
  for (let fran = 0; ; fran += SIDA) {
    const { data, error } = await hamta(fran, fran + SIDA - 1);
    if (error) throw new Error(error.message);
    ut.push(...((data ?? []) as T[]));
    if ((data ?? []).length < SIDA) return ut;
  }
}

/** Transaktionens id → bankraderna, äldst först. Null när kunden inte har några bankrader alls. */
export async function banktransaktioner(supabase: SupabaseClient, userId: string): Promise<Record<string, Banktransaktion[]> | null> {
  const [bankrader, betalningar, bokforda, { data: konton, error: kFel }] = await Promise.all([
    allaSidor<{ id: string; dublett_av: string | null; bank_konto_hash: string; bank_transaktion_id: string }>((a, b) =>
      supabase.from('transaktioner').select('id, dublett_av, bank_konto_hash, bank_transaktion_id')
        .eq('user_id', userId).eq('kalla', 'bank').order('id').range(a, b)),
    allaSidor<{ faktura_id: string | null; transaktion_id: string | null; konto_hash: string; bank_transaktion_id: string; sakerhet: string; status: string; del: string; kommentar: string | null }>((a, b) =>
      supabase.from('betalningskopplingar').select('faktura_id, transaktion_id, konto_hash, bank_transaktion_id, sakerhet, status, del, kommentar')
        .eq('user_id', userId).order('id').range(a, b)),
    allaSidor<{ transaktion_id: string }>((a, b) =>
      supabase.from('verifikationer').select('transaktion_id, transaktioner!inner(kalla)')
        .eq('user_id', userId).eq('transaktioner.kalla', 'bank').order('id').range(a, b)),
    supabase.from('bank_konton').select('konto_hash, namn, iban').eq('user_id', userId),
  ]);
  if (kFel) throw new Error(kFel.message);
  if (!bankrader.length && !betalningar.length) return null;

  // Kundens egna fakturor bokförs från sina appfiler: fakturans id står i filens sökväg
  const perFaktura = new Map<string, string[]>();
  if (betalningar.some((b) => b.faktura_id)) {
    const appens = await allaSidor<{ id: string; underlag: { file_path: string } }>((a, b) =>
      supabase.from('transaktioner').select('id, underlag:bokforing_underlag!inner(file_path)')
        .eq('user_id', userId).eq('underlag.source', APPDATA).order('id').range(a, b));
    for (const t of appens) {
      const k = appdataKalla(t.underlag.file_path);
      if (k?.slag === 'faktura') perFaktura.set(k.id, [...(perFaktura.get(k.id) ?? []), t.id]);
    }
  }

  type Om = Pick<Banktransaktion, 'osaker' | 'betalar' | 'kommentar'>;
  const UTAN: Om = { osaker: false, betalar: false, kommentar: '' };
  // Transaktion → bankradens nyckel → vad matchningen säger om kopplingen
  const kopplade = new Map<string, Map<string, Om>>();
  const avvisade = new Set<string>();
  const koppla = (transaktionId: string, nyckel: string, om: Om = UTAN) => {
    if (avvisade.has(`${transaktionId}|${nyckel}`)) return;
    const m = kopplade.get(transaktionId) ?? new Map<string, Om>();
    if (!m.has(nyckel)) m.set(nyckel, om);
    kopplade.set(transaktionId, m);
  };
  const malFor = (b: { faktura_id: string | null; transaktion_id: string | null }) =>
    b.transaktion_id ? [b.transaktion_id] : perFaktura.get(b.faktura_id ?? '') ?? [];
  for (const b of betalningar) {
    if (b.status === 'avvisad') for (const id of malFor(b)) avvisade.add(`${id}|${b.konto_hash}|${b.bank_transaktion_id}`);
  }
  // Betalningsmatchningen först: den vet hur säker kopplingen är
  for (const b of betalningar) {
    if (b.status === 'avvisad') continue;
    for (const id of malFor(b)) koppla(id, `${b.konto_hash}|${b.bank_transaktion_id}`, {
      osaker: b.status !== 'bekraftad' && b.sakerhet === 'forslag', betalar: b.del === 'betalning', kommentar: b.kommentar ?? '',
    });
  }
  const sjalvBokford = new Set(bokforda.map((v) => v.transaktion_id));
  for (const r of bankrader) {
    const nyckel = `${r.bank_konto_hash}|${r.bank_transaktion_id}`;
    if (sjalvBokford.has(r.id)) koppla(r.id, nyckel);
    if (r.dublett_av) koppla(r.dublett_av, nyckel);
  }

  type Rad = { konto_hash: string; transaktion_id: string; bokforingsdag: string | null; belopp_ore: number; valuta: string | null; text: string | null; motpart: string | null };
  const rader = new Map((await allaSidor<Rad>((a, b) =>
    supabase.from('bank_transaktioner').select('konto_hash, transaktion_id, bokforingsdag, belopp_ore, valuta, text, motpart')
      .eq('user_id', userId).order('konto_hash').order('transaktion_id').range(a, b)))
    .map((r) => [`${r.konto_hash}|${r.transaktion_id}`, r]));
  // Samma kontonamn som i fliken Bank: de sista siffrorna skiljer konton med samma namn åt
  const kontonamn = new Map((konton ?? []).map((k) => [k.konto_hash as string, [k.namn, k.iban ? `··${k.iban.slice(-4)}` : ''].filter(Boolean).join(' ') || null]));

  const ut: Record<string, Banktransaktion[]> = {};
  for (const [transaktionId, nycklar] of kopplade) {
    const lista = [...nycklar].flatMap(([nyckel, om]) => {
      const r = rader.get(nyckel);
      return r ? [{
        id: nyckel, datum: r.bokforingsdag ?? '', belopp: Number(r.belopp_ore) / 100, valuta: r.valuta ?? 'SEK',
        text: r.text ?? '', motpart: r.motpart ?? '', konto: kontonamn.get(r.konto_hash) ?? null, ...om,
      }] : [];
    });
    if (lista.length) ut[transaktionId] = lista.sort((a, b) => a.datum.localeCompare(b.datum));
  }
  return ut;
}
