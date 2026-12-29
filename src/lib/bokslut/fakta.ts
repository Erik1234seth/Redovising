import type { SupabaseClient } from '@supabase/supabase-js';
import { obetaldaFakturor } from '@/lib/kontering/kontantfaktura';
import { arVarAdress } from '@/lib/underlag/var-fil';
import { sieIngaendeBalans } from '@/lib/sie/ingaende-balans';
import { forraNeFor, ibFranNe, type SparadNe } from '@/lib/ne/forra-aret';
import type { Fakta } from './fragor';

/** Det vi redan vet om kunden inför bokslutet. Läser bara, och avgör vilka frågor som behövs (./fragor). */

/** Konto 62xx är också porto, som inte är delat med något privat. */
const TELE = /mobil|telefon|bredband|internet|fiber|telia|tele2|telenor|hi3g|comviq|hallon|vimla|fello/i;
/** Verifikationstexterna är för röriga att visa för kunden, så operatören får sitt vanliga namn. */
const OPERATORER: [RegExp, string][] = [[/fello/i, 'Fello'], [/telia/i, 'Telia'], [/tele2/i, 'Tele2'], [/telenor/i, 'Telenor'], [/hi3g|\btre\b/i, 'Tre'], [/comviq/i, 'Comviq'], [/hallon/i, 'Hallon'], [/vimla/i, 'Vimla']];
/** Vår egen avgift bokförs hos alla och säger inget om kundens år. */
const VAR_AVGIFT = /enkla bokslut|sethapp/i;
/** NE-raderna för förra årets balanser som styr en fråga: inventarier, lager och lån, som kontona de motsvarar. */
const IB_FALT: Record<string, string> = { '7212': '1220', '7240': '1400', '7380': '2350' };
const MAX_FAKTUROR = 8;

const kr = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });

interface Profil {
  id: string; email: string | null; full_name: string | null; start_ar: number | null; moms_period: string | null; forlangt_rakenskapsar: boolean | null;
  org_nr: string | null;
  ne_uppgifter: Record<string, { ib?: Record<string, number> }> | null;
  bokslut_checklista: { ne?: { underlagId?: string | null } } | null;
}

/** Något byrån bör kolla innan frågorna skickas: i en lista, och utskrivet hos kunden. */
export interface Varning { kort: string; text: string }

/** Alla sidor av en fråga till databasen, som annars stannar vid 1 000 rader. */
async function alla<T>(sida: (fran: number, till: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, steg = 500): Promise<T[]> {
  const ut: T[] = [];
  for (let fran = 0; ; fran += steg) {
    const { data, error } = await sida(fran, fran + steg - 1);
    if (error) throw new Error(`Kunde inte läsa bokföringen: ${error.message}`);
    const rader = (data ?? []) as T[];
    ut.push(...rader);
    if (rader.length < steg) return ut;
  }
}

export async function lasFakta(supabase: SupabaseClient, userId: string, ar: number, idag = new Date()): Promise<{ fakta: Fakta; profil: Profil; varningar: Varning[] }> {
  const { data: p, error } = await supabase.from('profiles')
    .select('id, email, full_name, start_ar, moms_period, forlangt_rakenskapsar, org_nr, ne_uppgifter, bokslut_checklista').eq('id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa kunden: ${error.message}`);
  if (!p) throw new Error('Kunden finns inte.');
  const profil = p as Profil;
  const [fran, till] = [`${ar}-01-01`, `${ar}-12-31`];

  const neId = profil.bokslut_checklista?.ne?.underlagId;
  const [ver, tx, ib, obetalda, appfakturor, neFil] = await Promise.all([
    alla<{ datum: string; text: string | null; verifikation_rader: { konto: string; belopp: number | string; borttagen: boolean | null; tillagd: boolean | null }[] }>((a, b) => supabase
      .from('verifikationer').select('id, datum, text, verifikation_rader(konto, belopp, borttagen, tillagd)')
      .eq('user_id', userId).gte('datum', fran).lte('datum', till).order('id').range(a, b)),
    // Mottaget men inte bokfört. Bankraderna räknas inte: de säger inget om kvittona.
    alla<{ datum: string; motpart: string | null }>((a, b) => supabase
      .from('transaktioner').select('id, datum, motpart').eq('user_id', userId).neq('kalla', 'bank').gte('datum', fran).lte('datum', till).order('id').range(a, b)),
    sieIngaendeBalans(supabase, { userIds: [userId], emails: [] }),
    obetaldaFakturor(supabase, userId),
    supabase.from('fakturor').select('faktura_nr, kund_namn, belopp_inkl_moms, valuta').eq('user_id', userId).eq('dokumenttyp', 'faktura').eq('status', 'obetald').lte('faktura_datum', till),
    neId ? supabase.from('bokforing_underlag').select('ne_bilaga').eq('id', neId).maybeSingle() : null,
  ]);
  if (appfakturor.error) throw new Error(`Kunde inte läsa fakturorna: ${appfakturor.error.message}`);

  const konton = new Set<string>();
  const operatorer = new Set<string>();
  let odeladTele = false;
  const manader = new Set<number>();
  let resultat = 0;
  for (const v of ver) {
    const rader = v.verifikation_rader.filter((r) => !r.borttagen && !r.tillagd);
    for (const r of rader) {
      if (/^[3-8]/.test(r.konto) && !/^899/.test(r.konto)) resultat -= Number(r.belopp);
      if (Math.abs(Number(r.belopp)) >= 0.005) konton.add(r.konto);
    }
    if (VAR_AVGIFT.test(v.text ?? '')) continue;
    manader.add(Number(v.datum.slice(5, 7)));
    // En rad på 2013 i samma verifikation är den privata delen
    if (TELE.test(v.text ?? '') && rader.some((r) => r.konto.startsWith('62')) && !rader.some((r) => r.konto === '2013')) {
      odeladTele = true;
      const operator = OPERATORER.find(([r]) => r.test(v.text ?? ''))?.[1];
      if (operator) operatorer.add(operator);
    }
  }
  for (const t of tx) if (!VAR_AVGIFT.test(t.motpart ?? '')) manader.add(Number(t.datum.slice(5, 7)));

  // Ett nytt företag räknas från första månaden vi har något från, eftersom startdagen inte är känd
  const forsta = profil.start_ar === ar ? Math.min(...manader, 13) : 1;
  const sista = idag.getFullYear() > ar ? 12 : idag.getMonth();
  const tommaManader = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => m >= forsta && m <= sista && !manader.has(m));

  const ibKonton = new Set(Object.entries(ib[String(ar)]?.saldon ?? {}).filter(([, s]) => Math.abs(s) >= 0.005).map(([k]) => k));
  const forraNe = forraNeFor(neFil?.data?.ne_bilaga as SparadNe | null | undefined, ar, profil.org_nr).ne;
  for (const [falt, belopp] of Object.entries({ ...(forraNe && ibFranNe(forraNe)), ...profil.ne_uppgifter?.[String(ar)]?.ib })) if (belopp && IB_FALT[falt]) ibKonton.add(IB_FALT[falt]);

  const lista = (rader: string[]) => (rader.length > MAX_FAKTUROR ? [...rader.slice(0, MAX_FAKTUROR), `och ${rader.length - MAX_FAKTUROR} till`] : rader);
  const faktura = (vem: string | null, belopp: number, valuta: string | null) => `${vem || 'Okänd'}, ${kr.format(belopp)} ${!valuta || valuta === 'SEK' ? 'kr' : valuta}`;
  const vantar = (riktning: 'in' | 'ut') => obetalda.filter((t) => t.riktning === riktning && t.kf.fakturadatum >= fran && t.kf.fakturadatum <= till)
    .map((t) => faktura(t.motpart, t.belopp, t.valuta));

  const varningar: Varning[] = [
    ...(profil.start_ar === null ? [{ kort: 'Startåret saknas', text: 'Startåret saknas på kunden. Fyll i det innan frågorna skickas, annars kan fel frågor komma med.' }] : []),
    ...(profil.forlangt_rakenskapsar && profil.start_ar === ar ? [{ kort: 'Förlängt räkenskapsår', text: `Kunden har förlängt räkenskapsår. Stämmer det ska inget bokslut göras för ${ar}.` }] : []),
    ...(arVarAdress(profil.email) ? [{ kort: 'Vårt eget konto', text: 'Det här är ett av våra egna konton, inte en kund.' }] : []),
    ...(!profil.email ? [{ kort: 'Mejladress saknas', text: 'Kunden saknar mejladress.' }] : []),
    ...(manader.size === 0 ? [{ kort: `Inget bokfört för ${ar}`, text: `Vi har varken bokfört eller fått något från ${ar}. Kolla att det är en kund som ska ha bokslut.` }] : []),
  ];

  return {
    profil, varningar,
    fakta: {
      ar, startAr: profil.start_ar, moms: profil.moms_period !== 'ingen-moms', tommaManader, tomt: manader.size === 0,
      konton, ibKonton, resultat, odeladTele: odeladTele ? [...operatorer] : null,
      kundfakturor: lista([...new Set([...appfakturor.data.map((f) => faktura(f.kund_namn, Number(f.belopp_inkl_moms), f.valuta)), ...vantar('in')])]),
      leverantorsfakturor: lista(vantar('ut')),
    },
  };
}
