import type { SupabaseClient } from '@supabase/supabase-js';
import { KUND_KOLUMNER, byggKundkontext, type Kund } from '@/lib/ai-test/kundkontext';
import { byggMejlkontext } from '@/lib/mejlkontext';
import type { ValdKontering } from './kontera';
import { fraga } from './modeller';
import { rensaMomsdelar, sammaMoms } from './momsdelar';
import { slaUppKonto } from './regelverk';

/**
 * Kundbilden: det konteringen behöver veta om kunden för att förstå en
 * enskild transaktion. Två delar:
 *
 * - Årslistan: alla kundens transaktioner, en rad var, byggd med kod varje
 *   gång. Den är alltid aktuell och kostar ingenting.
 * - Sammanställningen: en modell läser årslistan, mejlen och kundprofilen och
 *   skriver vad den ser — återkommande motparter och vad de är, privata
 *   mönster, lån, abonnemang, vad som är oklart. Den sparas i `kundbilder`
 *   och byggs om först när kunden fått många nya transaktioner, när den är
 *   gammal eller när någon ber om det (Kör om alla).
 *
 * Byråns val i Granska står med i årslistan som en stark ledtråd, inte som
 * facit — de kan vara fel de också. Till konteringen visas också kontot varje
 * rad redan fått (`medKonton`): bokfört, byråns val, eller AI:ns när båda
 * modellerna är gröna och överens. Då kan modellen själv se hur kundens
 * liknande köp konterats, också innan något hunnit bli verifikation.
 */

/** Betal- och momskonton. De säger inget om vad affären är, så de visas inte för en bokförd rad. */
const BETAL_OCH_MOMS = new Set(['1930', '2013', '2017', '2440', '1500', '2641', '2611', '2614', '2615', '2621', '2631', '2645', '2647']);

// Sonnet räcker: kundbilden byggs sällan och kräver inget djupt resonemang (provkört 2026-10-29)
const MODELL = 'claude-sonnet-5-5' as const;
// Så många rader får årslistan, de senaste först. Fler än så får inte plats med marginal.
const MAX_RADER = 1500;
const GAMMAL_DAGAR = 30;

export interface Arsrad {
  id: string;
  datum: string | null;
  riktning: 'in' | 'ut';
  belopp: number;
  moms: number | null;
  valuta: string | null;
  motpart: string | null;
  beskrivning: string | null;
  kalla: string;
  underlag_id: string | null;
  byrans_kontering: ValdKontering | null;
  bank_konto_hash?: string | null;
  bank_transaktion_id?: string | null;
}

export interface Arslista {
  rader: Arsrad[];
  /** Radens nummer i listan, K1, K2 … */
  nummer: Map<string, number>;
  text: string;
  filnamn: Map<string, string>;
}

/**
 * Kundens transaktioner, utom säkra dubbletter, som en kompakt lista i
 * datumordning. Med `medKonton` står kontot varje rad fått, utom för raderna
 * i `utanKontoFor` — de som konteras just nu. Ser modellen sitt eget gamla
 * svar upprepar den det, och då blir en omkörning efter en ny instruktion
 * meningslös.
 */
export async function hamtaArslista(
  supabase: SupabaseClient,
  userId: string,
  { medKonton = false, utanKontoFor = new Set<string>(), utanUnderlag = new Set<string>() }: {
    medKonton?: boolean;
    utanKontoFor?: Set<string>;
    /** Underlag vars transaktioner inte ska stå med alls — en provkörning läser dem på nytt. */
    utanUnderlag?: Set<string>;
  } = {},
): Promise<Arslista> {
  const rader: Arsrad[] = [];
  for (let fran = 0; rader.length < MAX_RADER; fran += 1000) {
    const { data, error } = await supabase.from('transaktioner')
      .select('id, datum, riktning, belopp, moms, valuta, motpart, beskrivning, kalla, underlag_id, byrans_kontering, bank_konto_hash, bank_transaktion_id')
      .eq('user_id', userId).is('dublett_av', null)
      .order('datum', { ascending: false, nullsFirst: false }).order('id')
      .range(fran, fran + 999);
    if (error) throw new Error(`Kunde inte läsa kundens transaktioner: ${error.message}`);
    rader.push(...(data ?? []) as Arsrad[]);
    if ((data ?? []).length < 1000) break;
  }
  const underlagIds = [...new Set(rader.map((r) => r.underlag_id).filter((x): x is string => !!x))];
  const filnamn = new Map<string, string>();
  // En sida som läses med ett annat underlag har inga egna transaktioner —
  // står det ändå några kvar på den är de gamla och hör inte hit
  const sidor = new Set<string>();
  for (let i = 0; i < underlagIds.length; i += 200) {
    const { data } = await supabase.from('bokforing_underlag').select('id, file_name, del_av').in('id', underlagIds.slice(i, i + 200));
    for (const f of data ?? []) {
      filnamn.set(f.id, f.file_name);
      if (f.del_av) sidor.add(f.id);
    }
  }
  const lista = rader.filter((r) => !r.underlag_id || (!sidor.has(r.underlag_id) && !utanUnderlag.has(r.underlag_id))).slice(0, MAX_RADER).reverse();

  const konton = medKonton ? await kontonFor(supabase, lista.map((r) => r.id).filter((id) => !utanKontoFor.has(id))) : new Map<string, string>();
  const betalningar = await fakturabetalningar(supabase, userId);
  const nummer = new Map(lista.map((r, i) => [r.id, i + 1]));
  // Bankradernas K-nummer, så att en faktura kan peka ut raden som betalade den
  const bankNummer = new Map(lista.filter((r) => r.bank_konto_hash && r.bank_transaktion_id).map((r) => [`${r.bank_konto_hash}|${r.bank_transaktion_id}`, nummer.get(r.id)!]));
  const text = lista.map((r, i) => {
    const vald = utanKontoFor.has(r.id) ? ''
      : konton.has(r.id) ? ` → ${konton.get(r.id)}`
      : r.byrans_kontering?.konto ? ` · byrån valde ${r.byrans_kontering.konto} ${slaUppKonto(r.byrans_kontering.konto)?.namn ?? ''}`.trimEnd() : '';
    const kalla = r.kalla === 'bank' ? 'bankrad' : r.kalla === 'woocommerce' ? 'webbutik' : filnamn.get(r.underlag_id ?? '') ?? 'fil';
    const betalning = betalningText(r, betalningar, nummer, bankNummer);
    return `K${i + 1} ${r.datum ?? 'okänt datum'} ${r.riktning === 'in' ? 'IN ' : 'UT '} ${Number(r.belopp)} ${r.valuta || 'SEK'} · ${r.motpart || '—'} · ${(r.beskrivning ?? '').slice(0, 80)} · ${kalla.slice(0, 40)}${betalning ? ` · ${betalning}` : ''}${vald}`;
  }).join('\n');
  return { rader: lista, nummer, text, filnamn };
}

const SAKERHET_TEXT = { saker: 'säker', trolig: 'trolig', forslag: 'osäker' } as const;

interface Fakturabetalning {
  konto_hash: string;
  bank_transaktion_id: string;
  bank_datum: string;
  bank_belopp: number;
  transaktion_id: string | null;
  del: string;
  typ: string;
  sakerhet: keyof typeof SAKERHET_TEXT;
  belopp: number;
  fakturor: { faktura_nr: string; kund_namn: string | null } | null;
}

/** Kundens kopplingar mellan fakturor och bankrader (betalningskopplingar). Tom om tabellen saknas. */
async function fakturabetalningar(supabase: SupabaseClient, userId: string): Promise<Fakturabetalning[]> {
  const { data, error } = await supabase
    .from('betalningskopplingar')
    .select('konto_hash, bank_transaktion_id, bank_datum, bank_belopp, transaktion_id, del, typ, sakerhet, belopp, fakturor(faktura_nr, kund_namn)')
    .eq('user_id', userId).neq('status', 'avvisad');
  return error || !data ? [] : (data as unknown as Fakturabetalning[]);
}

/**
 * Vad kopplingarna säger om en rad i listan:
 * - en bankrad: "betalar egen faktura 2026-003 till Kund AB (säker)" eller
 *   "betalar fakturan K12 (trolig)"
 * - en inskickad faktura: "betald enligt bankraden K340 2026-11-14 (säker)"
 */
function betalningText(r: Arsrad, kopplingar: Fakturabetalning[], nummer: Map<string, number>, bankNummer: Map<string, number>): string {
  const sak = (k: Fakturabetalning) => SAKERHET_TEXT[k.sakerhet] ?? k.sakerhet;
  const delText = (k: Fakturabetalning) => (k.typ === 'samlad' ? ` med ${Number(k.belopp)} kr av ${Math.abs(Number(k.bank_belopp))} kr` : '');
  const delar: string[] = [];
  if (r.bank_konto_hash && r.bank_transaktion_id) {
    for (const k of kopplingar) {
      if (k.konto_hash !== r.bank_konto_hash || k.bank_transaktion_id !== r.bank_transaktion_id) continue;
      if (k.fakturor) {
        const vad = k.del === 'skatteverket' ? 'Skatteverkets ROT/RUT-del för egen faktura' : k.typ === 'delbetalning' ? 'delbetalar egen faktura' : 'betalar egen faktura';
        delar.push(`${vad} ${k.fakturor.faktura_nr}${k.fakturor.kund_namn ? ` till ${k.fakturor.kund_namn}` : ''}${delText(k)} (${sak(k)})`);
      } else if (k.transaktion_id) {
        const n = nummer.get(k.transaktion_id);
        delar.push(`${k.typ === 'delbetalning' ? 'delbetalar' : 'betalar'} fakturan ${n ? `K${n}` : 'i en annan fil'}${delText(k)} (${sak(k)})`);
      }
    }
  }
  for (const k of kopplingar) {
    if (k.transaktion_id !== r.id) continue;
    const n = bankNummer.get(`${k.konto_hash}|${k.bank_transaktion_id}`);
    const vad = k.typ === 'delbetalning' ? 'delbetald' : k.typ === 'overbetalning' ? 'överbetald' : 'betald';
    delar.push(`${vad} enligt bankraden ${n ? `K${n} ` : ''}${k.bank_datum}, ${Math.abs(Number(k.belopp))} kr (${sak(k)})`);
  }
  return delar.join('; ');
}

/**
 * Kundens bokförda verifikationer som inte kommer från en transaktion här —
 * inlästa verifikationslistor, kassarapporter, SIE-filer — sammanfattade per
 * månad och konto. Utan dem ser kundens bokföring ut att sakna allt som
 * redan bokförts den vägen, till exempel försäljningen från ett kassasystem.
 */
export async function verifikationsSammanfattning(supabase: SupabaseClient, userId: string): Promise<string> {
  const rader: { datum: string; konto: string; belopp: number }[] = [];
  let antal = 0;
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await supabase.from('verifikationer')
      .select('datum, verifikation_rader(konto, belopp, borttagen)')
      .eq('user_id', userId).is('transaktion_id', null).order('datum').range(fran, fran + 999);
    if (error) throw new Error(`Kunde inte läsa kundens verifikationer: ${error.message}`);
    for (const v of data ?? []) {
      antal++;
      for (const r of (v.verifikation_rader ?? []) as { konto: string; belopp: number; borttagen: boolean }[]) {
        if (!r.borttagen) rader.push({ datum: String(v.datum), konto: r.konto, belopp: Number(r.belopp) });
      }
    }
    if ((data ?? []).length < 1000) break;
  }
  if (!antal) return '';
  const perManad = new Map<string, Map<string, number>>();
  const antalPerManad = new Map<string, number>();
  for (const r of rader) {
    const m = r.datum.slice(0, 7);
    const k = perManad.get(m) ?? perManad.set(m, new Map()).get(m)!;
    k.set(r.konto, (k.get(r.konto) ?? 0) + r.belopp);
  }
  const { data: datum } = await supabase.from('verifikationer').select('datum').eq('user_id', userId).is('transaktion_id', null).limit(5000);
  for (const d of datum ?? []) antalPerManad.set(String(d.datum).slice(0, 7), (antalPerManad.get(String(d.datum).slice(0, 7)) ?? 0) + 1);
  const kr = (n: number) => Math.round(n).toLocaleString('sv-SE');
  const text = [...perManad].sort((a, b) => a[0].localeCompare(b[0])).slice(-18).map(([m, konton]) => {
    const delar = [...konton].filter(([, b]) => Math.abs(b) >= 1).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 10)
      .map(([k, b]) => `${k} ${slaUppKonto(k)?.namn ?? ''} ${b > 0 ? 'debet' : 'kredit'} ${kr(Math.abs(b))}`.replace(/\s+/g, ' '));
    return `${m} (${antalPerManad.get(m) ?? 0} verifikationer): ${delar.join(' · ')}`;
  }).join('\n');
  return `REDAN BOKFÖRT — kundens inlästa verifikationer (verifikationslistor, kassarapporter, SIE), ${antal} st, per månad och konto:\n${text}\nDet som står här är bokfört. Det syns inte bland kundens transaktioner ovan, och det ska inte bokföras igen.`;
}

/**
 * De enskilda inlästa verifikationerna i månaderna, en rad var. Summorna ovan
 * räcker inte för att se om en transaktion är samma affär som en verifikation.
 */
export async function verifikationerIManader(supabase: SupabaseClient, userId: string, manader: string[]): Promise<string> {
  if (!manader.length) return '';
  const valda = new Set(manader);
  const kr = (n: number) => Math.round(Math.abs(n)).toLocaleString('sv-SE');
  const rader: string[] = [];
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await supabase.from('verifikationer')
      .select('id, serie, nummer, datum, text, verifikation_rader(konto, belopp, borttagen)')
      .eq('user_id', userId).is('transaktion_id', null).gte('datum', `${[...valda].sort()[0]}-01`).order('datum').range(fran, fran + 999);
    if (error) throw new Error(`Kunde inte läsa kundens verifikationer: ${error.message}`);
    for (const v of data ?? []) {
      if (!valda.has(String(v.datum).slice(0, 7))) continue;
      const konton = ((v.verifikation_rader ?? []) as { konto: string; belopp: number; borttagen: boolean }[])
        .filter((r) => !r.borttagen)
        .map((r) => `${r.konto} ${Number(r.belopp) > 0 ? 'debet' : 'kredit'} ${kr(Number(r.belopp))}`);
      rader.push(`${v.serie ?? ''}${v.nummer ?? ''} ${v.datum} · ${String(v.text ?? '').slice(0, 100)} · ${konton.join(', ')}`.trim());
    }
    if ((data ?? []).length < 1000) break;
  }
  return rader.length ? `ENSKILDA INLÄSTA VERIFIKATIONER i månaderna där kunden har obokförda transaktioner (${rader.length} st):\n${rader.join('\n')}` : '';
}

/**
 * De inlästa verifikationerna (SIE, verifikationslistor, kassarapporter) en
 * rad var, från och med förra året — så att Flöde ser om ett underlag redan
 * är bokfört, t.ex. en faktura vars nummer står i verifikationstexten.
 * Raderna numreras BOK1, BOK2 … och kan pekas på som dubblett.
 */
export async function bokfordaVerifikationer(
  supabase: SupabaseClient, userId: string, max = 1000,
): Promise<{ text: string; vNummer: Record<string, string>; vId: Record<string, string> }> {
  const fran = `${new Date().getFullYear() - 1}-01-01`;
  const kr = (n: number) => Math.round(Math.abs(n)).toLocaleString('sv-SE');
  const lista: { id: string; namn: string; rad: string }[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase.from('verifikationer')
      .select('id, serie, nummer, datum, text, verifikation_rader(konto, belopp, borttagen)')
      .eq('user_id', userId).is('transaktion_id', null).gte('datum', fran)
      .order('datum').order('nummer').range(start, start + 999);
    if (error) throw new Error(`Kunde inte läsa kundens verifikationer: ${error.message}`);
    for (const v of data ?? []) {
      const konton = ((v.verifikation_rader ?? []) as { konto: string; belopp: number; borttagen: boolean }[])
        .filter((r) => !r.borttagen && Number(r.belopp))
        .map((r) => `${r.konto} ${Number(r.belopp) > 0 ? 'debet' : 'kredit'} ${kr(Number(r.belopp))}`);
      const namn = `${v.serie ?? ''}${v.nummer ?? ''} ${v.datum} ${String(v.text ?? '').slice(0, 60)}`.replace(/\s+/g, ' ').trim();
      lista.push({ id: v.id as string, namn, rad: `${v.datum} ${v.serie ?? ''}${v.nummer ?? ''} · ${String(v.text ?? '').slice(0, 100)} · ${konton.join(', ')}`.replace(/\s+/g, ' ') });
    }
    if ((data ?? []).length < 1000) break;
  }
  if (!lista.length) return { text: '', vNummer: {}, vId: {} };
  // De senaste räcker när listan är lång — äldre underlag är oftast redan körda
  const visas = lista.slice(-max);
  const borta = lista.length - visas.length;
  const vNummer: Record<string, string> = {};
  // Verifikationens id, så att ett underlag kan kopplas till den (Flöde)
  const vId: Record<string, string> = {};
  // BOK, inte V: många kunder har verifikationsserien V, och då blandas "V17" ihop
  const rader = visas.map((v, i) => {
    vNummer[`BOK${i + 1}`] = v.namn;
    vId[`BOK${i + 1}`] = v.id;
    return `BOK${i + 1} ${v.rad}`;
  });
  return {
    text: `BOKFÖRDA VERIFIKATIONER — kundens inlästa verifikationer från ${fran}, en rad var (${visas.length} st${borta ? `, de ${borta} äldsta utelämnade` : ''}):\n${rader.join('\n')}\nDet som står här är bokfört och ska inte bokföras igen.`,
    vNummer,
    vId,
  };
}

/** Betalsättet med orden konteringen använder. Betalkontot sätts av systemet, inte av modellen. */
export function betalsattText(harForetagskonto: string | null | undefined): string {
  if (harForetagskonto === 'privatkonto' || harForetagskonto === 'nej') return 'BETALSÄTT: kunden betalar via privatkonto. Systemet sätter betalkontot: 2017 Egna insättningar vid köp och 2013 Övriga egna uttag vid försäljning.';
  if (harForetagskonto === 'bada') return 'BETALSÄTT: kunden betalar via både företagskonto och privatkonto. Betalkontot väljs per transaktion.';
  if (harForetagskonto) return 'BETALSÄTT: kunden betalar via företagskonto. Systemet sätter betalkontot 1930.';
  return '';
}

const kontonamn = (konton: string[]) => konton.map((k) => `${k} ${slaUppKonto(k)?.namn ?? ''}`.trim()).join(' + ');

/**
 * Kontot varje transaktion fått, med varifrån: bokförd, byrån eller AI. En
 * bokförd rad visar verifikationens konton. Byråns val går före AI:n, och
 * AI:n visas bara när konteringen är grön (och överens, där två modeller konterade förr).
 */
async function kontonFor(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const ut = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const del = ids.slice(i, i + 200);
    const [t, k, v] = await Promise.all([
      supabase.from('transaktioner').select('id, byrans_kontering').in('id', del),
      supabase.from('konteringar').select('transaktion_id, konto, momssats, momsdelar, omdome').in('transaktion_id', del),
      supabase.from('verifikationer').select('transaktion_id, verifikation_rader(konto, borttagen)').in('transaktion_id', del),
    ]);
    if (t.error ?? k.error ?? v.error) throw new Error(`Kunde inte läsa kundens konteringar: ${(t.error ?? k.error ?? v.error)!.message}`);
    for (const x of v.data ?? []) {
      const rader = ((x.verifikation_rader ?? []) as { konto: string; borttagen: boolean }[]).filter((r) => !r.borttagen && !BETAL_OCH_MOMS.has(r.konto));
      const konton = [...new Set(rader.map((r) => r.konto))];
      if (x.transaktion_id && konton.length) ut.set(x.transaktion_id, `${kontonamn(konton)} (bokförd)`);
    }
    for (const x of t.data ?? []) {
      const vald = x.byrans_kontering as ValdKontering | null;
      if (ut.has(x.id) || !vald?.konto) continue;
      const delar = rensaMomsdelar(vald.momsdelar);
      ut.set(x.id, `${kontonamn(delar ? [...new Set(delar.map((d) => d.konto ?? vald.konto))] : [vald.konto])} (byrån valde)`);
    }
    const perTransaktion = new Map<string, { konto: string | null; momssats: number | null; momsdelar: unknown; omdome: string }[]>();
    for (const x of k.data ?? []) perTransaktion.set(x.transaktion_id, [...(perTransaktion.get(x.transaktion_id) ?? []), x]);
    for (const [id, lista] of perTransaktion) {
      if (ut.has(id) || !lista.length) continue;
      const [a] = lista;
      const overens = lista.every((x) => x.omdome === 'gron' && x.konto && x.konto === a.konto
        && sammaMoms({ momssats: Number(x.momssats), momsdelar: rensaMomsdelar(x.momsdelar) }, { momssats: Number(a.momssats), momsdelar: rensaMomsdelar(a.momsdelar) }));
      if (!overens) continue;
      const delar = rensaMomsdelar(a.momsdelar);
      ut.set(id, `${kontonamn(delar ? [...new Set(delar.map((d) => d.konto ?? a.konto!))] : [a.konto!])} (AI, grön)`);
    }
  }
  return ut;
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kundbild'],
  properties: { kundbild: { type: 'string' } },
};

const FAST = `Du hjälper en svensk bokföringsbyrå att förstå en kund — en enskild näringsidkare med förenklat årsbokslut (K1), som bokför enligt kontantmetoden eller faktureringsmetoden (se kundprofilen) — innan kundens transaktioner konteras.

Du får kundprofilen, kundens mejl till byrån och en lista med kundens transaktioner (K1, K2 …). Skriv en kundbild på svenska som en kollega kan läsa på två minuter innan hen konterar en enskild transaktion. Den ska hjälpa till att förstå vad en transaktion är — inte välja konto.

Ta med:
- Vad verksamheten faktiskt gör, utifrån transaktionerna och mejlen, och om det skiljer sig från profilen.
- Återkommande motparter: vem de är, vad affären troligen gäller, ungefär hur ofta och vilka belopp. Hänvisa till rader (K12, K40).
- Intäkterna: varifrån de kommer, plattformar, kassasystem, Swish, utlandet.
- Mönster som tyder på privata transaktioner, egna insättningar och uttag, lån, leasing, abonnemang, försäkringar, skatter.
- Det som är oklart eller ser ovanligt ut och som konteringen bör vara försiktig med.
- Vad kunden själv har förklarat i mejlen om sina köp och sin verksamhet.

Byråns tidigare val står som "byrån valde" i listan. De är en stark ledtråd om vad en affär är, men de kan vara fel — återge mönstret, inte kontot som en regel.

Hitta inte på. Skriv "oklart" hellre än att gissa. Högst cirka 6 000 tecken, i stycken eller punkter.`;

/** Den sparade sammanställningen, eller null om ingen finns. */
export async function hamtaKundbild(supabase: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await supabase.from('kundbilder').select('text').eq('user_id', userId).maybeSingle();
  return data?.text || null;
}

/** Behöver sammanställningen byggas om? Ingen finns, den är gammal, eller kunden har fått många nya transaktioner. */
async function inaktuell(supabase: SupabaseClient, userId: string, antal: number): Promise<boolean> {
  const { data } = await supabase.from('kundbilder').select('byggd_at, antal_transaktioner, text').eq('user_id', userId).maybeSingle();
  if (!data?.text || !data.byggd_at) return true;
  if (Date.now() - Date.parse(data.byggd_at) > GAMMAL_DAGAR * 86_400_000) return true;
  return antal - (data.antal_transaktioner ?? 0) >= Math.max(10, Math.round((data.antal_transaktioner ?? 0) * 0.2));
}

/**
 * Bygger kundbilden om den behövs, eller alltid med `tvinga`. Svarar med om
 * den byggdes.
 */
export async function byggKundbild(supabase: SupabaseClient, userId: string, { tvinga = false } = {}): Promise<boolean> {
  const arslista = await hamtaArslista(supabase, userId);
  if (!tvinga && !(await inaktuell(supabase, userId, arslista.rader.length))) return false;

  const { data: profil, error } = await supabase.from('profiles').select(KUND_KOLUMNER).eq('id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa kunden: ${error.message}`);
  const mejl = await byggMejlkontext(supabase, { userId, emails: [(profil as unknown as Kund | null)?.email] });

  try {
    const { data, modell } = await fraga<{ kundbild: string }>(MODELL, {
      system: { fast: FAST, kund: '' },
      user: [
        byggKundkontext(profil as unknown as Kund | null),
        mejl ? `KUNDENS MEJL MED BYRÅN:\n${mejl}` : 'Det finns inga mejl från kunden.',
        betalsattText((profil as unknown as Kund | null)?.har_foretagskonto),
        `KUNDENS TRANSAKTIONER (${arslista.rader.length} st, äldst först):\n${arslista.text || '(inga än)'}`,
        await verifikationsSammanfattning(supabase, userId),
      ].filter(Boolean).join('\n\n'),
      namn: 'kundbild',
      schema: SCHEMA,
      anrop: { steg: 'kundbild', userId },
    });
    const { error: sFel } = await supabase.from('kundbilder').upsert({
      user_id: userId, text: data.kundbild.trim(), modell, byggd_at: new Date().toISOString(),
      antal_transaktioner: arslista.rader.length, fel: null,
    }, { onConflict: 'user_id' });
    if (sFel) throw new Error(`Kunde inte spara kundbilden: ${sFel.message}`);
    return true;
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err);
    await supabase.from('kundbilder').upsert({ user_id: userId, fel }, { onConflict: 'user_id' });
    throw new Error(`Kundbilden: ${fel}`);
  }
}
