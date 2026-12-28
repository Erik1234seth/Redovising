import type { SupabaseClient } from '@supabase/supabase-js';
import { obetaldaFakturor } from '@/lib/kontering/kontantfaktura';
import type { Alternativ, Fragetyp, Kundfraga } from './typer';

/**
 * Frågorna till kunden. Flöde skriver dem i samma svar som bokföringen
 * (regelverk/prompt-flode.md), och de sparas som förslag när körningen skrivs
 * (sparaFragor). Där står också frågan om när en faktura betalades
 * (sparaBetalfragor). Svarar kunden att den inte är betald än kommer samma
 * fråga igen efter en månad (fragaIgen).
 *
 * Byrån granskar förslagen i Flöde. Inget går till kunden härifrån (./utskick).
 */

/** En obetald faktura frågas om igen efter så många dagar. */
const FRAGA_OM_BETALNING_IGEN = 30;

export const FRAGEKOLUMNER = 'id, user_id, status, kalla, typ, fraga, forklaring, alternativ, generell, transaktion_ids, underlag_ids, bakgrund, svar, ordning, skickad_at, besvarad_at, behandlad_at, behandling_fel, forsok, kontext_sparad_at, korning, created_at';

const iDelar = <T,>(lista: T[], n: number) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

/** Kundens frågor, äldst först. */
export async function lasFragor(supabase: SupabaseClient, userId: string): Promise<Kundfraga[]> {
  const ut: Kundfraga[] = [];
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await supabase.from('kundfragor').select(FRAGEKOLUMNER)
      .eq('user_id', userId).order('created_at').order('ordning').order('id').range(fran, fran + 999);
    if (error) throw new Error(`Kunde inte läsa frågorna: ${error.message}`);
    ut.push(...((data ?? []) as unknown as Kundfraga[]));
    if ((data ?? []).length < 1000) return ut;
  }
}

/** Transaktionerna som finns kvar och fortfarande väntar på ett svar. */
async function vantande(supabase: SupabaseClient, userId: string, ids: string[]): Promise<Set<string>> {
  const ut = new Set<string>();
  for (const del of iDelar([...new Set(ids)], 200)) {
    const [{ data: tx, error }, { data: ver, error: vFel }] = await Promise.all([
      supabase.from('transaktioner').select('id').eq('user_id', userId).in('id', del)
        .is('byrans_kontering', null).is('dublett_av', null).is('dublett_orsak', null),
      supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', del),
    ]);
    if (error ?? vFel) throw new Error((error ?? vFel)!.message);
    const bokforda = new Set((ver ?? []).map((v) => v.transaktion_id as string));
    for (const t of tx ?? []) if (!bokforda.has(t.id as string)) ut.add(t.id as string);
  }
  return ut;
}

/**
 * Frågor vars köp lösts på annat sätt — bokförda, ändrade av byrån eller
 * ersatta när filen kördes om — blir inaktuella, så att kunden aldrig får en
 * fråga vi inte behöver svaret på. Svarar med frågorna som de står efteråt.
 */
export async function rensaInaktuella(supabase: SupabaseClient, userId: string): Promise<Kundfraga[]> {
  const alla = await lasFragor(supabase, userId);
  const oppna = alla.filter((f) => ['forslag', 'skickad', 'hoppad'].includes(f.status));
  if (!oppna.length) return alla;
  const flode = oppna.filter((f) => f.kalla === 'flode');
  const betal = oppna.filter((f) => f.kalla === 'betalning');
  const [kvar, obetalda] = await Promise.all([
    vantande(supabase, userId, flode.flatMap((f) => f.transaktion_ids)),
    betal.length ? obetaldaFakturor(supabase, userId).then((l) => new Set(l.map((t) => t.id))) : new Set<string>(),
  ]);
  const nu = new Date().toISOString();
  for (const f of oppna) {
    const lever = f.kalla === 'flode' ? kvar : obetalda;
    const ids = f.transaktion_ids.filter((id) => lever.has(id));
    if (ids.length === f.transaktion_ids.length) continue;
    const andring = ids.length ? { transaktion_ids: ids } : { status: 'inaktuell' as const };
    // Statusen prövas igen: kunden kan ha svarat under tiden
    const { data, error } = await supabase.from('kundfragor').update({ ...andring, updated_at: nu })
      .eq('id', f.id).eq('status', f.status).select('id');
    if (error) throw new Error(`Kunde inte uppdatera frågan: ${error.message}`);
    if (data?.length) Object.assign(f, andring);
  }
  return alla;
}

/** Frågan som den skrivs, utan vilka köp den gäller. */
export type NyFraga = Pick<Kundfraga, 'typ' | 'fraga' | 'forklaring' | 'alternativ' | 'generell' | 'bakgrund'>;
type FragaOmKop = NyFraga & Pick<Kundfraga, 'transaktion_ids' | 'underlag_ids'>;

/** Kunden svarade att fakturan inte var betald, för så länge sedan att vi frågar igen. */
const dagsIgen = (f: Kundfraga) => f.svar?.typ === 'ej_betald'
  && (f.besvarad_at ?? '') < new Date(Date.now() - FRAGA_OM_BETALNING_IGEN * 86_400_000).toISOString();

/** Kontantmetodens fakturor där betalningen inte syns och som ingen fråga är ute om, med kodens text. */
async function betalfragor(supabase: SupabaseClient, userId: string, fragor: Kundfraga[]): Promise<FragaOmKop[]> {
  const upptagna = new Set(fragor
    .filter((f) => f.kalla === 'betalning' && f.status !== 'inaktuell' && !dagsIgen(f)).flatMap((f) => f.transaktion_ids));
  return (await obetaldaFakturor(supabase, userId))
    // Vår egen avgift ser vi själva när den är betald
    .filter((t) => !t.uppgifter?.avgift && t.underlag_id && !t.fragad && !upptagna.has(t.id))
    .map((t) => {
      const vem = t.motpart?.trim();
      const nr = typeof t.uppgifter?.fakturanummer === 'string' && t.uppgifter.fakturanummer.trim() ? ` ${t.uppgifter.fakturanummer.trim()}` : '';
      return {
        typ: 'datum' as const, alternativ: [], generell: false,
        fraga: t.riktning === 'in'
          ? `När fick du betalt för faktura${nr}${vem ? ` till ${vem}` : ''}?`
          : `När betalade du fakturan${vem ? ` från ${vem}` : ''}?`,
        forklaring: null,
        transaktion_ids: [t.id], underlag_ids: [t.underlag_id!],
        bakgrund: `Kontantmetoden: betalningen syns inte. ${t.kf.forfallodatum ? `Förfallodag ${t.kf.forfallodatum}` : `Fakturadatum ${t.kf.fakturadatum}`}.`,
      };
    });
}

const TYPER: Fragetyp[] = ['val', 'text', 'datum', 'fil'];
const klipp = (v: unknown, n: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);

/** Alternativen som går att visa: minst två olika, annars är det en fritextfråga. */
export function rensaAlternativ(v: unknown): Alternativ[] {
  const ut: Alternativ[] = [];
  for (const a of Array.isArray(v) ? v : []) {
    const text = klipp(typeof a === 'string' ? a : a?.text, 120);
    if (!text || ut.some((x) => x.text.toLowerCase() === text.toLowerCase())) continue;
    const folj = klipp(a?.folj, 160);
    ut.push(folj ? { text, folj, ...(a?.folj_fil === true || a?.foljFil === true ? { foljFil: true } : {}) } : { text });
  }
  return ut.slice(0, 6);
}

/** AI:ns fråga som den sparas, eller null när den saknar text. */
export function rensaFraga(f: { typ?: unknown; fraga?: unknown; forklaring?: unknown; alternativ?: unknown; generell?: unknown; bakgrund?: unknown }): NyFraga | null {
  const fraga = klipp(f.fraga, 240);
  if (!fraga) return null;
  const alternativ = rensaAlternativ(f.alternativ);
  let typ = TYPER.includes(f.typ as Fragetyp) ? f.typ as Fragetyp : 'text';
  if (typ === 'val' && alternativ.length < 2) typ = 'text';
  return {
    typ, fraga, forklaring: klipp(f.forklaring, 240) || null, alternativ: typ === 'val' ? alternativ : [],
    generell: f.generell === true && typ !== 'fil' && typ !== 'datum', bakgrund: klipp(f.bakgrund, 500) || null,
  };
}

/** Sparar nya frågor som förslag. Frågor vars köp ersatts eller lösts blir inaktuella. */
export async function sparaFragor(supabase: SupabaseClient, userId: string, nya: FragaOmKop[], kalla: Kundfraga['kalla'] = 'flode'): Promise<void> {
  const fragor = await rensaInaktuella(supabase, userId);
  if (!nya.length) return;
  const start = fragor.reduce((m, f) => Math.max(m, f.ordning), 0) + 1;
  const { error } = await supabase.from('kundfragor').insert(nya.map((f, i) => ({ ...f, user_id: userId, status: 'forslag', kalla, ordning: start + i })));
  if (error) throw new Error(`Kunde inte spara frågorna: ${error.message}`);
}

/**
 * Frågorna om betaldagen för transaktionerna Flöde just skrev, med AI:ns text.
 * Koden avgör vilka fakturor som väntar, så att banken räknas med. Missade
 * AI:n en av dem används kodens text, annars skulle fakturan bli liggande.
 */
export async function sparaBetalfragor(supabase: SupabaseClient, userId: string, texter: Map<string, Pick<NyFraga, 'fraga' | 'forklaring'> | null>): Promise<void> {
  if (!texter.size) return;
  const nya = (await betalfragor(supabase, userId, await lasFragor(supabase, userId)))
    .filter((f) => texter.has(f.transaktion_ids[0]))
    .map((f) => ({ ...f, ...texter.get(f.transaktion_ids[0]) }));
  if (nya.length) await sparaFragor(supabase, userId, nya, 'betalning');
}

/** Kundens rad i kundfrage_utskick. Skapas första gången. */
export async function utskicksrad(supabase: SupabaseClient, userId: string): Promise<void> {
  const { error } = await supabase.from('kundfrage_utskick').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (error) throw new Error(`Kunde inte förbereda utskicket: ${error.message}`);
}

/** Tar låset. Falskt när någon annan redan håller på. */
export async function tagLas(supabase: SupabaseClient, userId: string, kolumn: 'forbereds_at' | 'behandlas_at', giltigMs: number): Promise<boolean> {
  await utskicksrad(supabase, userId);
  const { data, error } = await supabase.from('kundfrage_utskick').update({ [kolumn]: new Date().toISOString() })
    .eq('user_id', userId).or(`${kolumn}.is.null,${kolumn}.lt.${new Date(Date.now() - giltigMs).toISOString()}`).select('user_id');
  if (error) throw new Error(`Kunde inte låsa kundens frågor: ${error.message}`);
  return !!data?.length;
}

export async function slappLas(supabase: SupabaseClient, userId: string, kolumn: 'forbereds_at' | 'behandlas_at', fel: string | null = null): Promise<void> {
  const { error } = await supabase.from('kundfrage_utskick').update({ [kolumn]: null, fel }).eq('user_id', userId);
  if (error) console.error(`[kundfragor] låset för ${userId} släpptes inte:`, error.message);
}

/** Kl 18: fakturor kunden sa inte var betalda får samma fråga igen efter en månad. */
export async function fragaIgen(supabase: SupabaseClient): Promise<{ kunder: number; fragor: number; fel: string[] }> {
  const { data, error } = await supabase.from('kundfragor').select('user_id').eq('kalla', 'betalning').eq('status', 'besvarad').eq('svar->>typ', 'ej_betald').limit(1000);
  if (error) throw new Error(`Kunde inte läsa frågorna: ${error.message}`);
  const res = { kunder: 0, fragor: 0, fel: [] as string[] };
  for (const userId of new Set((data ?? []).map((f) => f.user_id as string))) {
    try {
      const fragor = await lasFragor(supabase, userId);
      const forra = new Map(fragor.filter((f) => f.kalla === 'betalning' && dagsIgen(f)).flatMap((f) => f.transaktion_ids.map((id) => [id, { fraga: f.fraga, forklaring: f.forklaring }] as const)));
      if (!forra.size) continue;
      const nya = (await betalfragor(supabase, userId, fragor))
        .filter((f) => forra.has(f.transaktion_ids[0])).map((f) => ({ ...f, ...forra.get(f.transaktion_ids[0]) }));
      if (!nya.length) continue;
      await sparaFragor(supabase, userId, nya, 'betalning');
      res.kunder++;
      res.fragor += nya.length;
    } catch (err) {
      res.fel.push(`${userId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return res;
}
