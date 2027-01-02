import type { SupabaseClient } from '@supabase/supabase-js';
import { arImporterad, momsdag } from '@regelverk/konton';
import { giltiga, ingaendeBalans, perioder, type Period } from './huvudbok';
import type { MomsVer } from './moms/period';
import { B_FALT, R_FALT, ibFranSaldon, raknaNe, type NeManuellt } from './ne/ne';
import { sieIngaendeBalans } from './sie/ingaende-balans';

/**
 * Ett räkenskapsår ur kundens bokföring, till rapporterna i portalen. Sidan
 * räknar själv fram rapporterna ur det (./rapporter), med samma beräkningar som
 * byråns, så att byte av rapport eller period inte behöver fråga igen.
 */

export type Verifikation = MomsVer & { id: string };
export interface NeRad { rad: string; namn: string; belopp: number; summa?: boolean }
export interface Bokforingsar {
  /** Året som visas. Null när inget är bokfört än. */
  ar: Period | null;
  /** Räkenskapsåren som har bokföring, nyast först. */
  arlista: Period[];
  verifikationer: Verifikation[];
  /** Ingående balans per konto, debet positivt. */
  ingaende: Record<string, number>;
  /** Namnen på konton som bara finns i den ingående balansen. */
  kontonamn: Record<string, string>;
  /** NE-bilagan, när den är inlämnad. */
  ne: { resultat: NeRad[]; balans: NeRad[] } | null;
}

interface Profil { start_ar: number | null; forlangt_rakenskapsar: boolean | null; ne_uppgifter: Record<string, NeManuellt> | null }

async function allaVerifikationer(supabase: SupabaseClient, userId: string): Promise<Verifikation[]> {
  const ut: Verifikation[] = [];
  for (let n = 0; ; n += 1000) {
    const { data, error } = await supabase.from('verifikationer')
      .select('id, serie, nummer, datum, text, balanserad, kalla, transaktion_id, transaktioner(uppgifter), verifikation_rader(radnr, konto, kontonamn, belopp, borttagen, tillagd)')
      .eq('user_id', userId).not('datum', 'is', null).order('datum').order('id').range(n, n + 999);
    if (error) throw new Error(error.message);
    for (const v of data ?? []) {
      const rader = [...(v.verifikation_rader ?? [])].sort((a, b) => a.radnr - b.radnr);
      const trans = v.transaktioner as unknown as { uppgifter: Record<string, unknown> | null } | null;
      ut.push({
        id: v.id, serie: v.serie ?? '', nummer: v.nummer ?? '', datum: v.datum, text: v.text?.trim() ?? '', balanserad: v.balanserad,
        importerad: arImporterad({ kalla: v.kalla, transaktionId: v.transaktion_id }),
        momsdag: trans ? momsdag(rader.map((r) => r.konto), trans.uppgifter) : null,
        transaktioner: rader.map((r) => ({ konto: r.konto, kontonamn: r.kontonamn?.trim() ?? '', belopp: Number(r.belopp), borttagen: r.borttagen, tillagd: r.tillagd })),
      });
    }
    if ((data ?? []).length < 1000) return ut;
  }
}

/** `id` är årets id ur arlista. Utan det blir det senaste året med bokföring, så att januari inte öppnar ett tomt år. */
export async function bokforingsar(supabase: SupabaseClient, userId: string, id?: string | null): Promise<Bokforingsar> {
  const [{ data, error }, sieIb, alla] = await Promise.all([
    supabase.from('profiles').select('start_ar, forlangt_rakenskapsar, ne_uppgifter').eq('id', userId).maybeSingle(),
    sieIngaendeBalans(supabase, { userIds: [userId], emails: [] }),
    allaVerifikationer(supabase, userId),
  ]);
  if (error) throw new Error(error.message);
  const profil = data as Profil | null;

  const arlista = perioder(alla, profil?.start_ar ?? null, !!profil?.forlangt_rakenskapsar);
  const idag = new Date().toISOString().slice(0, 10);
  const ar = arlista.find((p) => p.id === id) ?? arlista.find((p) => p.fran <= idag) ?? arlista[0] ?? null;
  if (!ar) return { ar: null, arlista, verifikationer: [], ingaende: {}, kontonamn: {}, ne: null };

  const ingaende = Object.fromEntries(ingaendeBalans(alla, sieIb, ar).saldon);
  const iAret = (d: string) => d >= ar.fran && d <= ar.tom;
  // Momsen kan höra till ett annat år än bokföringen, när leveransen skedde före årsskiftet
  const verifikationer = alla.filter((v) => iAret(v.datum) || (!!v.momsdag && iAret(v.momsdag)));

  const bokforda = new Set(verifikationer.flatMap((v) => v.transaktioner.filter((t) => t.kontonamn).map((t) => t.konto)));
  const utanNamn = [...new Set([...Object.keys(ingaende), ...verifikationer.flatMap((v) => v.transaktioner.map((t) => t.konto))])].filter((k) => !bokforda.has(k));
  const kontonamn: Record<string, string> = {};
  if (utanNamn.length) {
    const { data: konton } = await supabase.from('regelverk').select('nyckel, data').eq('slag', 'konto').in('nyckel', utanNamn);
    for (const k of konton ?? []) kontonamn[k.nyckel] = (k.data as { namn?: string }).namn ?? '';
    for (const v of alla) for (const t of v.transaktioner) if (t.kontonamn && utanNamn.includes(t.konto)) kontonamn[t.konto] ||= t.kontonamn;
  }

  return { ar, arlista, verifikationer, ingaende, kontonamn, ne: await inlamnadNe() };

  /** NE-bilagan som byrån lämnat in den (admin/_ne): årets rader, med det som fyllts i för hand före SIE-filen. */
  async function inlamnadNe(): Promise<Bokforingsar['ne']> {
    const inkomstar = ar!.tom.slice(0, 4);
    const { data: inlamnad, error: fel } = await supabase.from('inlamningar').select('id')
      .eq('profile_id', userId).eq('typ', 'ne').eq('period', inkomstar).maybeSingle();
    if (fel) throw new Error(fel.message);
    if (!inlamnad) return null;
    const manuellt = profil?.ne_uppgifter?.[inkomstar] ?? {};
    const sie = sieIb[inkomstar];
    const rader = alla.filter((v) => v.datum.startsWith(inkomstar)).flatMap((v) => giltiga(v).map((t) => ({ ...t, importerad: v.importerad })));
    const ne = raknaNe(rader, { ...manuellt, ib: { ...(sie ? ibFranSaldon(sie.saldon) : {}), ...manuellt.ib } });
    const b = (skuld: boolean) => B_FALT.filter((f) => f.skuld === skuld).map((f) => ({ rad: f.rad, namn: f.namn, belopp: ne.b[f.kod] }));
    return {
      resultat: [...R_FALT.map((f) => ({ rad: f.rad, namn: f.namn, belopp: ne.r[f.kod] })), { rad: 'R11', namn: 'Bokfört resultat', belopp: ne.r11, summa: true }],
      balans: [...b(false), { rad: 'B10', namn: 'Eget kapital', belopp: ne.b10, summa: true }, ...b(true)],
    };
  }
}
