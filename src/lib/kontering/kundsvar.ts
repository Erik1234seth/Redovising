import type { SupabaseClient } from '@supabase/supabase-js';
import { kontonamn, laddaRegelverk, prompt } from '@regelverk/las';
import { iKo } from '@/lib/ai-anrop';
import { KUND_KOLUMNER, byggKundkontext, type Kund } from '@/lib/ai-test/kundkontext';
import { hamtaInstruktioner, kontextFor } from '@/lib/transaktioner/instruktioner';
import type { Tillrackligt } from '@/lib/transaktioner/tillrackligt';
import { svarText, type Svar } from '@/lib/kundfragor/typer';
import { tolkaBetalsatt } from './betalsatt';
import { TRANSAKTION_KOLUMNER, omdomeAv, planeradeVerifikationer, provaSvaret, type Kontering, type Transaktion } from './kontera';
import { leverantorstext, sokLeverantor } from './leverantorsdatabas';
import { fraga } from './modeller';
import { KONTERING, MODELL, SAKNAS, type Konteringssvar } from './omgang/anrop';
import type { Resultat, ResultatTransaktion } from './omgang/svar';
import { bokforForfallna } from './preliminar';
import { underlagetsDelar, type Filrad } from './underlag';

/**
 * Kundsvar: kunden har svarat på en fråga i appen, och köpet frågan gällde
 * bokförs klart. En egen, kort prompt (regelverk/prompt-kundsvar.md) med samma
 * regler och kontoplan som Flöde. AI:n får underlaget, Flödes förslag, frågan
 * och svaret — inte kundens alla köp och mejl.
 *
 * Räcker svaret blir konteringen grön och bokförs direkt. Annars ligger köpet
 * kvar i Granska med det som återstår. Filens andra köp rörs inte.
 */

/** Det transaktionen bär med sig i `tillrackligt`. */
interface Vantande extends Tillrackligt {
  /** Senaste gången den bokfördes om efter ett svar. */
  provad_at?: string;
  omkorningar?: number;
}

type Rad = Omit<Transaktion, 'tillrackligt'> & { created_at: string; tillrackligt: Vantande; fraga_utkast_id: string | null };

const SAMTIDIGA = 4;
/** Så många köp per anrop, så att allt blir klart inom funktionens tid. */
export const KOP_PER_ANROP = 8;

const iDelar = <T,>(lista: T[], n: number) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

/** Kundens köp som inte är bokförda och där byrån inte valt konto. Utan `ids` bara de där något saknas. */
async function lasVantande(supabase: SupabaseClient, userId: string, ids?: string[]): Promise<Rad[]> {
  let q = supabase.from('transaktioner')
    .select(`${TRANSAKTION_KOLUMNER}, created_at, fraga_utkast_id`)
    .eq('user_id', userId).is('byrans_kontering', null).is('dublett_av', null).is('dublett_orsak', null).limit(1000);
  q = ids ? q.in('id', ids) : q.eq('tillrackligt->>status', 'saknar');
  const { data, error } = await q;
  if (error) throw new Error(`Kunde inte läsa köpen som väntar: ${error.message}`);
  const rader = ((data ?? []) as unknown as Rad[])
    .map((r) => ({ ...r, tillrackligt: r.tillrackligt ?? { status: 'tillrackligt' as const, saknas: [], antaganden: '', modell: '' } }));
  const bokforda = new Set<string>();
  for (const del of iDelar(rader.map((r) => r.id), 200)) {
    const { data: v, error: vFel } = await supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', del);
    if (vFel) throw new Error(vFel.message);
    for (const x of v ?? []) bokforda.add(x.transaktion_id as string);
  }
  return rader.filter((r) => !bokforda.has(r.id));
}

export interface PendingInfo {
  /** När frågan om köpet skickades till kunden, annars null. */
  fragaSkickad: string | null;
  /** Ett förslag på fråga finns, men har inte skickats. */
  utkast: boolean;
  provadAt: string | null;
  omkorningar: number;
  /** Kundens svar i appen, annars null. */
  svar: string | null;
}

/** Till Flöde: köpen som väntar på information, och om kunden fått frågan. Nyckel: transaktionens id. */
export async function pendingInfo(supabase: SupabaseClient, userId: string): Promise<Record<string, PendingInfo>> {
  const rader = await lasVantande(supabase, userId);
  const utkastIds = [...new Set(rader.map((r) => r.fraga_utkast_id).filter((x): x is string => !!x))];
  const utkast = new Map<string, string | null>();
  for (const del of iDelar(utkastIds, 200)) {
    const { data } = await supabase.from('mejl_utkast').select('id, sent_at').in('id', del);
    for (const u of data ?? []) utkast.set(u.id as string, (u.sent_at as string | null) ?? null);
  }
  const { data: fragor, error } = await supabase.from('kundfragor').select('status, transaktion_ids, skickad_at, svar').eq('user_id', userId)
    .in('status', ['forslag', 'skickad', 'besvarad']).order('created_at').limit(1000);
  if (error) throw new Error(`Kunde inte läsa frågorna till kunden: ${error.message}`);
  // Den senaste frågan om köpet gäller
  const fragaOm = new Map((fragor ?? []).flatMap((f) => (f.transaktion_ids as string[]).map((id) => [id, f] as const)));
  return Object.fromEntries(rader.map((r) => {
    const skickat = r.fraga_utkast_id ? utkast.get(r.fraga_utkast_id) : undefined;
    const f = fragaOm.get(r.id);
    return [r.id, {
      fragaSkickad: (f?.skickad_at as string | null | undefined) ?? skickat ?? null,
      utkast: f ? f.status === 'forslag' : !!r.fraga_utkast_id && skickat === null,
      svar: f?.status === 'besvarad' ? svarText(f.svar as Svar) : null,
      provadAt: r.tillrackligt.provad_at ?? null,
      omkorningar: r.tillrackligt.omkorningar ?? 0,
    }];
  }));
}

export const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['kontering', 'saknas', 'datum'],
  properties: { kontering: KONTERING, saknas: SAKNAS, datum: { type: 'string', description: 'ÅÅÅÅ-MM-DD när svaret ger ett datum som saknades eller var fel, annars tom sträng' } },
};
interface AiSvar { kontering: Konteringssvar; saknas: { vad: string; varfor: string }[]; datum: string }

/** Affären som den lästes ut ur underlaget, och Flödes förslag. */
function affaren(t: Rad, f: { konto: string | null; momssats: number | null; motivering: string | null; flaggor: unknown } | undefined): string {
  const flaggor = ((f?.flaggor ?? []) as { typ?: string; text?: string }[]).filter((x) => x.typ !== 'saknas').map((x) => x.text);
  return [
    'AFFÄREN',
    `Datum: ${t.datum ?? 'saknas'}`,
    `Riktning: ${t.riktning === 'in' ? 'pengar in' : 'pengar ut'}`,
    `Belopp: ${Number(t.belopp)} ${t.valuta || 'SEK'}, varav moms ${t.moms ? Number(t.moms) : 'framgår inte'}`,
    `Motpart: ${t.motpart ?? '—'}${t.vat_nummer ? `, VAT-nummer ${t.vat_nummer}` : ''}`,
    `Vad det gäller: ${t.beskrivning ?? '—'}`,
    t.uppgifter && Object.keys(t.uppgifter).length ? `Uppgifter ur underlaget: ${JSON.stringify(t.uppgifter)}` : '',
    f?.konto ? `FÖRSLAGET DÅ: ${f.konto} ${kontonamn(f.konto)}, moms ${Number(f.momssats) || 0} %. ${f.motivering ?? ''}` : 'FÖRSLAGET DÅ: inget.',
    ...t.tillrackligt.saknas.map((s) => `Saknades: ${s.vad}${s.varfor ? ` — ${s.varfor}` : ''}`),
    ...flaggor.map((x) => (x ? `Att ta ställning till: ${x}` : '')),
  ].filter(Boolean).join('\n');
}

/** Byråns instruktion för leverantören, när köpet är från en i leverantörsdatabasen. */
function leverantoren(t: Rad): string {
  if (t.riktning !== 'ut') return '';
  const [l] = [t.vat_nummer, t.motpart].filter((s): s is string => !!s?.trim()).flatMap(sokLeverantor);
  return l ? `LEVERANTÖRSDATABASEN\n${leverantorstext(l)}` : '';
}

export interface KundsvarUtfall {
  provade: number;
  /** Blev gröna och bokfördes. */
  bokforda: number;
  /** Köpets id och felet. */
  fel: { id: string; text: string }[];
}

/** Bokför köpen klart med kundens svar. `svar` är frågan och svaret som text, efter transaktionens id. */
export async function bokforKundsvar(supabase: SupabaseClient, userId: string, svar: Map<string, string>): Promise<KundsvarUtfall> {
  const utfall: KundsvarUtfall = { provade: 0, bokforda: 0, fel: [] };
  const rader = await lasVantande(supabase, userId, [...svar.keys()]);
  if (!rader.length) return utfall;
  await laddaRegelverk(supabase, { nytt: true });

  const { data: profil, error } = await supabase.from('profiles').select(KUND_KOLUMNER).eq('id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa kunden: ${error.message}`);
  const kund = profil as unknown as Kund | null;
  const betalsatt = tolkaBetalsatt(kund?.har_foretagskonto ?? null);
  if (!betalsatt) throw new Error('Välj först om kunden betalar via företagskonto eller privatkonto (Kundkontext).');
  const underlagIds = [...new Set(rader.map((t) => t.underlag_id).filter((x): x is string => !!x))];
  const [instruktioner, { data: forslag, error: fFel }] = await Promise.all([
    hamtaInstruktioner(supabase, { userId, underlagIds }),
    supabase.from('konteringar').select('transaktion_id, konto, momssats, motivering, flaggor').in('transaktion_id', rader.map((t) => t.id)),
  ]);
  if (fFel) throw new Error(`Kunde inte läsa förslagen: ${fFel.message}`);
  const instruktion = prompt('prompt-kundsvar.md');

  const losta: string[] = [];
  const andrade = new Map<string, Kontering>();
  await iKo(rader, SAMTIDIGA, async (rad) => {
    try {
      const { data: filrader } = rad.underlag_id
        ? await supabase.from('transaktioner').select('id, datum, riktning, belopp, valuta, motpart, beskrivning').eq('underlag_id', rad.underlag_id).order('radnr')
        : { data: [] };
      const { data: ai } = await fraga<AiSvar>(MODELL, {
        system: { fast: instruktion, kund: `KUNDEN\n${byggKundkontext(kund)}` },
        delat: rad.underlag_id ? await underlagetsDelar(supabase, rad.underlag_id, (filrader ?? []) as Filrad[]) : [],
        user: [
          kontextFor(instruktioner, rad),
          affaren(rad, (forslag ?? []).find((f) => f.transaktion_id === rad.id)),
          leverantoren(rad),
          `KUNDENS SVAR\n${svar.get(rad.id)}`,
        ].filter(Boolean).join('\n\n'),
        namn: 'kundsvar', schema: SCHEMA,
        anrop: { steg: 'kundsvar', userId, underlagId: rad.underlag_id },
      });

      const nu = new Date().toISOString();
      const datum = /^\d{4}-\d{2}-\d{2}$/.test(ai.datum) ? ai.datum : rad.datum;
      const { t, k } = await provaSvaret(supabase, { ...rad, datum }, betalsatt, ai.kontering, { spara: true });
      const saknas = (ai.saknas ?? []).filter((s) => s.vad?.trim());
      if (saknas.length || k.status === 'Komplettering') {
        k.flaggor.push({ typ: 'saknas', allvar: 'granskning', text: saknas.length ? `Saknas: ${saknas.map((s) => s.vad).join(', ')}` : 'Kundens svar räckte inte.' });
        k.omdome = omdomeAv(k.flaggor);
      }

      // Ett nytt förslag ersätter det gamla
      const { error: dFel } = await supabase.from('konteringar').delete().eq('transaktion_id', rad.id).neq('modell', MODELL);
      if (dFel) throw new Error(dFel.message);
      const { error: kFel } = await supabase.from('konteringar').upsert({
        transaktion_id: rad.id, user_id: userId, modell: MODELL, konto: k.konto, motkonto: k.motkonto, momssats: k.momssats, momsdelar: k.momsdelar,
        omvand: k.omvand, motivering: k.motivering, regler: k.regler, granskning: { status: k.status, kundsvar: true }, flaggor: k.flaggor, omdome: k.omdome, created_at: nu,
      }, { onConflict: 'transaktion_id,modell' });
      if (kFel) throw new Error(kFel.message);
      const tillrackligt: Vantande = {
        ...rad.tillrackligt, status: saknas.length ? 'saknar' : 'tillrackligt', saknas, provad_at: nu, omkorningar: (rad.tillrackligt.omkorningar ?? 0) + 1,
      };
      const { error: tFel } = await supabase.from('transaktioner').update({ tillrackligt, datum, uppgifter: t.uppgifter, konterad_at: nu }).eq('id', rad.id);
      if (tFel) throw new Error(tFel.message);

      utfall.provade++;
      andrade.set(rad.id, k);
      if (k.omdome === 'gron') losta.push(rad.id);
    } catch (err) {
      utfall.fel.push({ id: rad.id, text: err instanceof Error ? err.message : String(err) });
    }
  });

  if (losta.length) {
    const { bokforda, fel } = await bokforForfallna(supabase, { userId, transaktionIds: losta, nu: true });
    utfall.bokforda = bokforda;
    if (fel.length) console.error('[kundsvar] kunde inte bokföras:', fel.join(' · '));
  }
  if (andrade.size) {
    await visaIFlode(supabase, userId, andrade).catch((err) =>
      console.error('[kundsvar] Flöde kunde inte uppdateras:', err instanceof Error ? err.message : err));
  }
  return utfall;
}

/** Flöde visar körningarna (kontering_prov), så det nya skrivs in där transaktionen står. */
async function visaIFlode(supabase: SupabaseClient, userId: string, andrade: Map<string, Kontering>) {
  const nu = new Date().toISOString();
  const [{ data: profil }, { data: trans, error: tFel }, { data: rader, error }] = await Promise.all([
    supabase.from('profiles').select('har_foretagskonto, redovisningsmetod').eq('id', userId).maybeSingle(),
    supabase.from('transaktioner').select(TRANSAKTION_KOLUMNER).in('id', [...andrade.keys()]),
    supabase.from('kontering_prov').select('id, resultat').eq('user_id', userId).eq('status', 'klar').is('jamfor_med', null)
      .order('created_at', { ascending: false }).limit(200),
  ]);
  if (tFel ?? error) throw new Error((tFel ?? error)!.message);
  const betalsatt = tolkaBetalsatt(profil?.har_foretagskonto ?? null);
  const perId = new Map(((trans ?? []) as unknown as Rad[]).map((t) => [t.id, t]));
  const visa = (r: { konto: string; belopp: number }[]) => r.map((x) => ({ konto: x.konto, kontonamn: kontonamn(x.konto), belopp: x.belopp }));

  const gjorda = new Set<string>();
  for (const rad of rader ?? []) {
    const resultat = rad.resultat as Resultat | null;
    let andrat = false;
    for (const x of (resultat?.filer ?? []).flatMap((f) => f.transaktioner)) {
      // Den nyaste körningen där transaktionen står är den som visas
      const k = x.transaktionId && !gjorda.has(x.transaktionId) ? andrade.get(x.transaktionId) : undefined;
      const t = x.transaktionId ? perId.get(x.transaktionId) : undefined;
      if (!k || !t) continue;
      let verifikation: ResultatTransaktion['verifikation'] = null;
      let faktura: ResultatTransaktion['faktura'] = null;
      if (k.konto && betalsatt) {
        try {
          const plan = planeradeVerifikationer(t, k.konto, k.momssats ?? 0, betalsatt, profil?.redovisningsmetod ?? null, k.motkonto ?? undefined, k.momsdelar, k.omvand);
          verifikation = visa(plan[0].rader);
          if (plan[1]) faktura = { datum: plan[0].datum, betalning: { datum: plan[1].datum, rader: visa(plan[1].rader) } };
        } catch { /* Verifikationen visas inte — konteringen syns ändå */ }
      }
      const { flaggor, omdome, status, konto, motkonto, momssats, momsdelar, omvand, motivering, logg, regler } = k;
      const nytt: Partial<ResultatTransaktion> = {
        datum: t.datum, uppgifter: t.uppgifter ?? {}, kronor: t.kronor, saknas: t.tillrackligt.saknas, preliminara: [], fel: null, verifikation, faktura,
        omkord: { at: nu, antal: t.tillrackligt.omkorningar ?? 1, lost: omdome === 'gron' },
        kontering: { status, konto, kontonamn: konto ? kontonamn(konto) : '', motkonto, momssats, momsdelar, omvand, motivering, logg, regler, flaggor, omdome },
      };
      Object.assign(x, nytt);
      gjorda.add(x.transaktionId!);
      andrat = true;
    }
    if (andrat) {
      const { error: uFel } = await supabase.from('kontering_prov').update({ resultat }).eq('id', rad.id);
      if (uFel) throw new Error(uFel.message);
    }
  }
}
