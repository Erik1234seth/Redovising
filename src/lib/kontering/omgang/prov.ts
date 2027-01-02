import type { SupabaseClient } from '@supabase/supabase-js';
import { MODELL, type Svar } from './anrop';
import { kanSkickas } from './filer';
import { forberedOmgang, type Filpost, type Hoppad, type Kontext } from './forbered';
import { leverantor, type Flodesmodell } from './leverantor';
import type { Svarsstatus, Vantelage } from './openai';
import { skrivResultat, godkannTransaktion, lasInBokforda } from './skriv';
import { provaSvar, type Resultat } from './svar';
import { FONSTER, fonstretI, type Fonster } from './svarstid';
import { AVRUNDNING, arKortkop, betalkonto, valjKonto } from '../kontera';
import { betalsattFor, betalvag, medBetalvag, tolkaBetalsatt } from '../betalsatt';
import { kandaBetaldagar, kontantfaktura } from '../kontantfaktura';
import { raknaOmTillKronor } from '../kronor';
import { angivenOmvand, momsI, redigerbaraRader, slaIhopDelar, utanMomsbelopp, type Momsdel, type Omvand } from '../momsdelar';
import { KREDITKORT, omvandFor, utanMoms } from '@regelverk/konton';
import { kontonamn, laddaRegelverk, slaUppKonto } from '@regelverk/las';
import { AVGIFT } from '@/lib/avgift/bokfor';
import { matchaBetalningar } from '@/lib/betalningar/kor';
import { korSokverktyg } from '../leverantorsdatabas';
import { synkaAppdata } from '@/lib/underlag/appdata';

/**
 * Flöde: konteringen sedan 2026-11-07. Omgången körs på valda underlag med
 * GPT-6.2 Sol eller Claude Opus 5.5 (./leverantor). Svaret prövas i kod och
 * skrivs till bokföringen (./skriv) — transaktioner och konteringar — och
 * körningen sparas i `kontering_prov` så att den syns i fliken Flöde.
 *
 * Varje del av omgången är en rad. Svaret hämtas när adminsidan frågar
 * (`uppdateraProv`), och då raderas filerna hos leverantören.
 *
 * Jämförelse (`jamfor_med`): samma underlag körs också med den andra
 * modellen, men det svaret skrivs inte till bokföringen. Det prövas först när
 * huvudkörningen är klar, så att "Förut" i Flöde visar huvudmodellens
 * kontering bredvid. Byrån kan välja jämförelsen i stället (`anvandJamforelse`).
 */

export interface Provrad {
  id: string;
  created_at: string;
  user_id: string;
  korning: string;
  del: number;
  delar: number;
  status: 'forbereder' | 'skickad' | 'tar-emot' | 'klar' | 'fel';
  /** Modellen som körde (./leverantor). */
  modell: string;
  /** Jämförelse med huvudkörningen (dess `korning`): skrivs inte till bokföringen. */
  jamfor_med: string | null;
  underlag_ids: string[];
  filer: Filpost[];
  varningar: Hoppad[];
  /** Svarets id hos leverantören — OpenAI-svaret eller Claudes batch. */
  openai_id: string | null;
  kontext: Kontext | null;
  resultat: unknown;
  usage: Record<string, unknown> | null;
  kostnad_usd: number | null;
  uppskattade_tokens: number | null;
  fel: string | null;
  klar_at: string | null;
}

const STEG = 'flode';

async function raderaFiler(modell: string, filer: Filpost[]) {
  const lev = leverantor(modell);
  await Promise.all(filer.filter((f) => f.fileId).map((f) => lev.raderaFil(f.fileId!).catch((err) =>
    console.error(`[kontering-prov] kunde inte radera ${f.fileId}:`, err instanceof Error ? err.message : err))));
}

/**
 * Underlagen som Kör Flöde tar: de som inte lästs i Flöde, eller där kunden
 * skickat något nytt sedan dess. Inte övriga filer, sidor av ett annat
 * underlag, filer vars verifikationer redan lästs in (SIE, verifikationslistor)
 * eller filtyper AI:n inte läser. Det Flöde själv bokfört hindrar
 * inte — det ersätts när filen körs om. Med `alla` tas allt som redan körts,
 * också sidorna (Kör om alla).
 */
export async function underlagAttKora(supabase: SupabaseClient, userId: string, alla = false): Promise<string[]> {
  // Kundens fakturor och registreringar i appen blir underlag först (@/lib/underlag/appdata)
  await synkaAppdata(supabase, userId).catch((err) =>
    console.error(`[flode] appdata för ${userId}:`, err instanceof Error ? err.message : err));
  const { data, error } = await supabase.from('bokforing_underlag')
    .select('id, file_name, mime_type, sortering, del_av, flode_at, kund_svar_at, verifikationer_inlagda_at, source')
    .eq('user_id', userId).limit(5000);
  if (error) throw new Error(`Kunde inte läsa underlagen: ${error.message}`);
  const kandidater = (data ?? []).filter((u) =>
    (!u.sortering || u.sortering === 'underlag')
    && u.source !== AVGIFT // bokförs av sig själv (@/lib/avgift)
    && (alla || !u.del_av)
    && !u.verifikationer_inlagda_at
    && kanSkickas(u)
    && (alla || !u.flode_at || (!!u.kund_svar_at && u.kund_svar_at > u.flode_at)));
  if (!kandidater.length) return [];

  // Verifikationer på filen som inte kommer från en transaktion (SIE, inläst verifikationslista)
  const ids = kandidater.map((u) => u.id);
  const bokforda = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: ver } = await supabase.from('verifikationer').select('underlag_id').in('underlag_id', ids.slice(i, i + 200)).is('transaktion_id', null);
    for (const v of ver ?? []) bokforda.add(v.underlag_id as string);
  }
  return ids.filter((id) => !bokforda.has(id));
}

/** Lägger till sidorna som hör till underlagen, så att dokumenten läses hela. */
export async function medSidor(supabase: SupabaseClient, userId: string, ids: string[]): Promise<string[]> {
  const alla = new Set(ids);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from('bokforing_underlag').select('id')
      .eq('user_id', userId).in('del_av', ids.slice(i, i + 200)).is('verifikationer_inlagda_at', null);
    if (error) throw new Error(`Kunde inte läsa underlagens sidor: ${error.message}`);
    for (const u of data ?? []) alla.add(u.id as string);
  }
  return [...alla];
}

/**
 * Startar en körning med modellen. Sidor som hör till underlagen följer med. Svarar med körningens id när alla delar är
 * skickade. Med `jamforMed` blir det en jämförelse med den körningen, med
 * `fonster` ett billigare svar inom 2 eller 8 timmar (./svarstid).
 */
export async function startaProv(
  supabase: SupabaseClient, userId: string, underlagIds: string[],
  o: { modell: Flodesmodell; korning?: string; jamforMed?: string | null; fonster?: Fonster | null },
): Promise<string> {
  await laddaRegelverk(supabase, { nytt: true });
  underlagIds = await medSidor(supabase, userId, underlagIds);
  // Vår egen avgift bokförs av sig själv (@/lib/avgift), även om filen valts
  const { data: avgifter, error: aFel } = await supabase.from('bokforing_underlag').select('id').eq('user_id', userId).eq('source', AVGIFT).limit(1000);
  if (aFel) throw new Error(`Kunde inte läsa underlagen: ${aFel.message}`);
  const avgiftsfiler = new Set(avgifter.map((u) => u.id));
  underlagIds = underlagIds.filter((id) => !avgiftsfiler.has(id));
  const korning = o.korning ?? crypto.randomUUID();
  const lev = leverantor(o.modell);
  const bas = { modell: lev.modell, jamfor_med: o.jamforMed ?? null };
  // Matcha mot banken först: fakturor som lästs förut får sin betalning utpekad för AI:n. Nya filer
  // matchas efteråt (skrivResultat), för beloppet är okänt tills de lästs.
  await matchaBetalningar(supabase, userId).catch((err) => console.error('[flode] betalningsmatchningen före körningen misslyckades:', err));
  const forb = await forberedOmgang(supabase, userId, underlagIds, lev);
  const delar = forb.delar.length;

  // Inget gick att skicka — raden visar varför
  if (!delar) {
    const { error } = await supabase.from('kontering_prov').insert({
      ...bas, user_id: userId, korning, status: 'klar', underlag_ids: underlagIds, varningar: forb.hoppade, kontext: forb.kontext,
      resultat: { filer: [], anteckningar: [], kontroller: ['Inget underlag gick att skicka.'], hoppade: forb.hoppade }, klar_at: new Date().toISOString(),
    });
    if (error) throw new Error(`Kunde inte spara provkörningen: ${error.message}`);
    return korning;
  }

  for (const [i, d] of forb.delar.entries()) {
    const { data: rad, error } = await supabase.from('kontering_prov').insert({
      ...bas,
      user_id: userId,
      korning,
      del: i + 1,
      delar,
      status: 'forbereder',
      // Grannsidorna läses i sina egna delar; filerna står ändå med så att de raderas med delen
      underlag_ids: d.filer.filter((f) => !f.granne).map((f) => f.underlagId),
      filer: d.filer,
      // Filerna som inte skickades står på första delen
      varningar: i === 0 ? forb.hoppade : [],
      kontext: forb.kontext,
      uppskattade_tokens: d.tokens,
    }).select('id').single();
    if (error) {
      await raderaFiler(lev.modell, d.filer);
      throw new Error(`Kunde inte spara provkörningen: ${error.message}`);
    }
    try {
      // Claude går alltid som batch och har inget fönster
      const fonster = lev.modell === MODELL ? o.fonster ?? null : null;
      const id = await lev.skicka(d.kropp, fonster && { fonster, id: rad.id });
      await supabase.from('kontering_prov').update({
        status: 'skickad', openai_id: id, ...(fonster ? { usage: { fonster, skickad_at: new Date().toISOString() } } : {}),
      }).eq('id', rad.id);
    } catch (err) {
      await raderaFiler(lev.modell, d.filer);
      await supabase.from('kontering_prov').update({ status: 'fel', fel: err instanceof Error ? err.message : String(err), klar_at: new Date().toISOString() }).eq('id', rad.id);
    }
  }
  return korning;
}

/**
 * Hämtar svaret för en skickad del om det är klart, prövar det och sparar
 * resultatet. Bara en fråga åt gången tar emot samma rad. En jämförelse väntar
 * tills huvudkörningen är klar, och skrivs inte.
 */
export async function uppdateraProv(supabase: SupabaseClient, rad: Provrad): Promise<void> {
  if (rad.status !== 'skickad' || !rad.openai_id) return;
  if (rad.jamfor_med) {
    const { count } = await supabase.from('kontering_prov').select('id', { count: 'exact', head: true })
      .eq('korning', rad.jamfor_med).in('status', ['forbereder', 'skickad', 'tar-emot']);
    if (count) return;
  }
  const lev = leverantor(rad.modell);
  const svar = await lev.hamtaSvar(rad.openai_id);
  await laddaRegelverk(supabase);
  if (!svar.klar && svar.verktyg) return svaraPaSokning(supabase, rad, svar);
  if (!svar.klar) {
    // OpenAI tappar ibland ett bakgrundsjobb: det står som queued för alltid och
    // sidan väntar på det. Efter KO_GRANS avbryts det, och underlagen kan köras om.
    if (svar.status === 'queued' && Date.now() - skickad(rad) > koGrans(rad)) await avbrytFastnad(supabase, rad);
    return;
  }

  // Ta raden — en annan flik kan fråga samtidigt
  const { data: tagen } = await supabase.from('kontering_prov').update({ status: 'tar-emot' }).eq('id', rad.id).eq('status', 'skickad').eq('openai_id', rad.openai_id).select('id');
  if (!tagen?.length) return;

  // Tidigare vändor med sökningar har redan kostat
  const kostnad = plus(rad.kostnad_usd, await lev.logga({ steg: STEG, userId: rad.user_id }, svar, vantelage(rad)));
  // Sökningarna sparas med användningen, så att det syns vad modellen letade efter
  const klar = { usage: { ...svar.usage, webbsokningar: svar.sokningar, ...sokningarna(rad), ...fonstretI(rad.usage) }, kostnad_usd: kostnad, klar_at: new Date().toISOString() };

  try {
    if (!svar.ok) throw new Error(svar.fel);
    let data: Svar;
    try {
      data = JSON.parse(svar.text) as Svar;
    } catch {
      throw new Error(`Svaret var inte JSON: ${svar.text.slice(0, 200)}`);
    }
    if (!rad.kontext) throw new Error('Körningens kontext saknas');
    const resultat = await provaSvar(supabase, rad.user_id, rad.filer, data, rad.kontext, rad.varningar ?? []);
    if (fonstretI(rad.usage)) await taBortNyare(supabase, rad, resultat);
    if (!rad.jamfor_med) await skrivResultat(supabase, rad.user_id, rad.filer, resultat, svar.modell || lev.modell);
    await supabase.from('kontering_prov').update({ ...klar, status: 'klar', svar: data, resultat }).eq('id', rad.id);
    // Redan bokförda underlag: verifikationerna läses in när körningen är sparad
    if (!rad.jamfor_med && await lasInBokforda(supabase, resultat)) {
      await supabase.from('kontering_prov').update({ resultat }).eq('id', rad.id);
    }
  } catch (err) {
    await supabase.from('kontering_prov').update({ ...klar, status: 'fel', fel: err instanceof Error ? err.message : String(err) }).eq('id', rad.id);
  } finally {
    await raderaFiler(lev.modell, rad.filer);
  }
}

const vantelage = (rad: Provrad): Vantelage | null => {
  const f = fonstretI(rad.usage);
  return f && { fonster: f.fonster, id: rad.id };
};

/**
 * Ett svar som dröjt i timmar kan komma efter en nyare körning av samma fil, till
 * exempel när kunden svarat på en fråga. Den nyare gäller: filen tas bort ur
 * svaret, så att den inte skrivs över.
 */
async function taBortNyare(supabase: SupabaseClient, rad: Provrad, resultat: Resultat): Promise<void> {
  const { data, error } = await supabase.from('kontering_prov').select('underlag_ids')
    .eq('user_id', rad.user_id).eq('status', 'klar').is('jamfor_med', null).gt('created_at', rad.created_at)
    .neq('korning', rad.korning).overlaps('underlag_ids', rad.underlag_ids);
  if (error) throw new Error(`Kunde inte läsa de nyare körningarna: ${error.message}`);
  const nyare = new Set((data ?? []).flatMap((r) => r.underlag_ids as string[]));
  resultat.filer = resultat.filer.filter((f) => !nyare.has(f.underlagId));
}

/** Hur många av underlagen som redan väntar på ett billigare svar. De ska inte köras en gång till. */
export async function antalSomVantar(supabase: SupabaseClient, userId: string, underlagIds: string[]): Promise<number> {
  const { data, error } = await supabase.from('kontering_prov').select('underlag_ids, usage')
    .eq('user_id', userId).in('status', ['skickad', 'tar-emot']).is('jamfor_med', null);
  if (error) throw new Error(`Kunde inte läsa körningarna: ${error.message}`);
  const vantar = new Set((data ?? []).filter((r) => fonstretI(r.usage)).flatMap((r) => r.underlag_ids as string[]));
  return underlagIds.filter((id) => vantar.has(id)).length;
}

const plus = (a: number | null, b: number | null) => (a === null && b === null ? null : Number(a ?? 0) + (b ?? 0));

/** Så många gånger får AI:n söka innan den måste svara. */
const MAX_SOKVANDOR = 3;

/** Det AI:n hittills sökt på i leverantörsdatabasen, en lista per vända. */
const sokningarna = (rad: Provrad): { leverantorssokningar?: string[][] } => {
  const s = rad.usage?.leverantorssokningar;
  return Array.isArray(s) ? { leverantorssokningar: s as string[][] } : {};
};

/**
 * AI:n söker i leverantörsdatabasen innan den svarar. Sökningen görs här och
 * skickas tillbaka, och raden väntar på det nya svaret. Filerna behövs än.
 */
async function svaraPaSokning(supabase: SupabaseClient, rad: Provrad, svar: Extract<Svarsstatus, { status: 'verktyg' }>): Promise<void> {
  const { data: tagen } = await supabase.from('kontering_prov').update({ status: 'tar-emot' })
    .eq('id', rad.id).eq('status', 'skickad').eq('openai_id', rad.openai_id!).select('id');
  if (!tagen?.length) return;
  const lev = leverantor(rad.modell);
  const vanta = vantelage(rad);
  const kostnad_usd = plus(rad.kostnad_usd, await lev.logga({ steg: STEG, userId: rad.user_id }, svar, vanta));
  try {
    const korda = svar.verktyg.map((v) => ({ id: v.id, ...korSokverktyg(v.argument) }));
    const vandor = [...(sokningarna(rad).leverantorssokningar ?? []), korda.flatMap((k) => k.sokningar)];
    const id = await lev.fortsatt(rad.openai_id!, korda, vandor.length >= MAX_SOKVANDOR, vanta);
    const { error } = await supabase.from('kontering_prov')
      .update({ status: 'skickad', openai_id: id, kostnad_usd, usage: { leverantorssokningar: vandor, ...(vanta ? { fonster: vanta.fonster, skickad_at: new Date().toISOString() } : {}) } }).eq('id', rad.id);
    if (error) throw new Error(`Kunde inte spara sökningen: ${error.message}`);
  } catch (err) {
    await supabase.from('kontering_prov').update({ status: 'fel', kostnad_usd, fel: err instanceof Error ? err.message : String(err), klar_at: new Date().toISOString() }).eq('id', rad.id);
    await raderaFiler(rad.modell, rad.filer);
  }
}

/** Så länge ett svar får stå i kö hos leverantören innan det räknas som fastnat. */
const KO_GRANS_MS = 60 * 60 * 1000;
/** Ett svar i ett fönster får stå i kö hela fönstret och lika länge till: tiden är ett mål, ingen garanti. */
const koGrans = (rad: Provrad) => KO_GRANS_MS * (1 + 2 * (vantelage(rad) ? FONSTER[vantelage(rad)!.fonster].timmar : 0));
/** När den senaste vändan skickades. */
const skickad = (rad: Provrad) => Date.parse(fonstretI(rad.usage)?.skickad_at ?? rad.created_at);

/**
 * Avbryter en del som fastnat i leverantörens kö och sätter den som fel.
 * Inget skrivs, så underlagen står som förut: nya kommer med i nästa Kör Flöde,
 * redan körda får köras om.
 */
export async function avbrytFastnad(supabase: SupabaseClient, rad: Provrad): Promise<boolean> {
  const { data: tagen } = await supabase.from('kontering_prov').update({ status: 'tar-emot' }).eq('id', rad.id).eq('status', 'skickad').select('id');
  if (!tagen?.length) return false;
  const lev = leverantor(rad.modell);
  if (rad.openai_id) await lev.avbryt(rad.openai_id).catch((err) =>
    console.error(`[kontering-prov] kunde inte avbryta ${rad.openai_id}:`, err instanceof Error ? err.message : err));
  await raderaFiler(lev.modell, rad.filer ?? []);
  const timmar = Math.round((Date.now() - skickad(rad)) / 3_600_000);
  await supabase.from('kontering_prov').update({
    status: 'fel', klar_at: new Date().toISOString(),
    fel: `AI:n startade aldrig: svaret stod i kö i ${timmar === 1 ? '1 timme' : `${timmar} timmar`} och avbröts. Kör om underlagen.`,
  }).eq('id', rad.id);
  return true;
}

/**
 * Byrån väljer jämförelsen i stället för huvudkörningen: svaret prövas på nytt
 * mot det som nu är bokfört och skrivs, och körningen blir en vanlig körning.
 * Den är nyare än huvudkörningen och ersätter den därför i listan.
 */
export async function anvandJamforelse(supabase: SupabaseClient, userId: string, korning: string): Promise<void> {
  const { data, error } = await supabase.from('kontering_prov').select('id, status, modell, jamfor_med, filer, kontext, varningar, svar')
    .eq('user_id', userId).eq('korning', korning).order('del');
  if (error) throw new Error(`Kunde inte läsa körningen: ${error.message}`);
  const delar = (data ?? []) as (Pick<Provrad, 'id' | 'status' | 'modell' | 'jamfor_med' | 'filer' | 'kontext' | 'varningar'> & { svar: Svar | null })[];
  if (!delar.length) throw new Error('Körningen finns inte');
  if (!delar.some((d) => d.jamfor_med)) throw new Error('Körningen är redan bokförd');
  if (delar.some((d) => d.status !== 'klar' && d.status !== 'fel')) throw new Error('Jämförelsen är inte klar än');
  for (const d of delar) {
    if (d.status === 'klar' && d.svar && d.kontext) {
      const resultat = await provaSvar(supabase, userId, d.filer, d.svar, d.kontext, d.varningar ?? []);
      await skrivResultat(supabase, userId, d.filer, resultat, d.modell);
      const { error: uFel } = await supabase.from('kontering_prov').update({ resultat, jamfor_med: null }).eq('id', d.id);
      if (uFel) throw new Error(`Kunde inte spara körningen: ${uFel.message}`);
      if (await lasInBokforda(supabase, resultat)) await supabase.from('kontering_prov').update({ resultat }).eq('id', d.id);
    } else {
      await supabase.from('kontering_prov').update({ jamfor_med: null }).eq('id', d.id);
    }
  }
}

/**
 * Byrån godkänner en gul kontering som den är, eller ångrar det. Det blir
 * samma sak som att välja kontot i Kontering, och sparas också på körningen.
 */
export async function godkannProv(
  supabase: SupabaseClient, userId: string, radId: string, fil: string, nr: number, godkand: boolean,
): Promise<void> {
  const { data, error } = await supabase.from('kontering_prov').select('resultat').eq('id', radId).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa körningen: ${error.message}`);
  const resultat = data?.resultat as Resultat | null;
  const t = resultat?.filer.find((f) => f.fil === fil)?.transaktioner.find((x) => x.nr === nr);
  if (!resultat || !t) throw new Error('Transaktionen finns inte i körningen');
  if (godkand && t.kontering?.omdome !== 'gul') throw new Error('Bara gula konteringar kan godkännas');
  if (!t.transaktionId) throw new Error('Transaktionen är inte bokförd — välj körningen först');
  await godkannTransaktion(supabase, userId, t, godkand);
  t.godkand = godkand ? { at: new Date().toISOString() } : null;
  const { error: uFel } = await supabase.from('kontering_prov').update({ resultat }).eq('id', radId);
  if (uFel) throw new Error(`Kunde inte spara godkännandet: ${uFel.message}`);
}

/** Det byrån kan ändra på en transaktion i Flöde. */
export interface Redigering {
  datum: string;
  beskrivning: string;
  motpart: string;
  belopp: number;
  /** Kontona beloppet ligger på, inklusive moms och i underlagets valuta. moms null = räknas ur satsen. */
  rader: { konto: string; momssats: number; belopp: number; moms: number | null }[];
  /** Betalkontot, eller null för det kunden brukar betala från. */
  motkonto: string | null;
}

const ore = (n: number) => Math.round(n * 100) / 100;

/** Raderna slagna ihop per konto och sats, med momsen uträknad där den inte angetts. Störst belopp först. */
function medMomsen(rader: Momsdel[], omvand: Omvand | null): (Momsdel & { konto: string })[] {
  return slaIhopDelar(rader.map((d) => {
    const utan = utanMomsbelopp(d.konto!, omvand);
    // Noll kronor i moms är 0 % — annars räknas momsen fram ur satsen när den bokförs
    const momssats = utanMoms(d.konto!) || (!utan && d.moms === 0) ? 0 : d.momssats;
    return { ...d, momssats, moms: !momssats || utan ? null : d.moms ?? momsI(d.belopp, momssats) };
  })).map((d) => ({ ...d, konto: d.konto!, belopp: ore(d.belopp), moms: d.moms === null ? null : ore(d.moms) }))
    .filter((d) => d.belopp);
}

const radText = (delar: Momsdel[]) => delar.map((d) => `${d.konto} ${d.momssats} %${delar.length > 1 ? ` ${d.belopp}` : ''}`).join(' + ');

/**
 * Byrån ändrar en transaktion i Flöde: datum, förklaring, motpart, belopp,
 * betalkonto och ett eller flera konton med moms. Momskontona räknas fram ur
 * raderna som vanligt. Den bokförs direkt med byråns val, som när en gul
 * godkänns, och en tidigare verifikation byts mot den nya. Det gamla står i
 * transaktionens anteckning. Körs filen om ersätts ändringen.
 *
 * Har byrån ändrat belopp eller moms gäller byråns belopp: underlagets belopp
 * exklusive moms prövas inte längre mot totalen (uppgifter.rattad_av_byran,
 * se angivetNetto i ../kontera).
 */
export async function redigeraProv(
  supabase: SupabaseClient, userId: string, radId: string, fil: string, nr: number, r: Redigering,
): Promise<void> {
  await laddaRegelverk(supabase);
  const { data, error } = await supabase.from('kontering_prov').select('resultat, jamfor_med').eq('id', radId).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa körningen: ${error.message}`);
  const resultat = data?.resultat as Resultat | null;
  const t = resultat?.filer.find((f) => f.fil === fil)?.transaktioner.find((x) => x.nr === nr);
  if (!resultat || !t) throw new Error('Transaktionen finns inte i körningen — ladda om sidan');
  if (data?.jamfor_med) throw new Error('En jämförelse är inte bokförd — välj den först');
  if (!t.transaktionId) throw new Error('Transaktionen finns inte i bokföringen');
  if (t.dublett.status === 'dublett') throw new Error('En dubblett bokförs inte');

  const datum = String(r.datum ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) throw new Error('Datumet ska skrivas ÅÅÅÅ-MM-DD');
  const belopp = ore(Number(r.belopp));
  if (!(belopp > 0)) throw new Error('Beloppet måste vara större än noll');
  if (!Array.isArray(r.rader) || !r.rader.length) throw new Error('Konto saknas — ladda om sidan');
  const beskrivning = String(r.beskrivning ?? '').trim();
  const motpart = String(r.motpart ?? '').trim();

  const { data: rad, error: tFel } = await supabase.from('transaktioner')
    .select('datum, beskrivning, motpart, belopp, moms, valuta, riktning, kronor, anteckning, uppgifter').eq('id', t.transaktionId).eq('user_id', userId).maybeSingle();
  if (tFel) throw new Error(`Kunde inte läsa transaktionen: ${tFel.message}`);
  if (!rad) throw new Error('Transaktionen finns inte längre i bokföringen — ladda om sidan');

  const k = t.kontering;
  const gamlaRader = redigerbaraRader(t);
  // Tillgångens omvända moms gäller så länge kontot och satsen står kvar
  const angiven = angivenOmvand(k);
  const omvand = angiven && r.rader.some((d) => String(d.konto).trim() === k?.konto && Number(d.momssats) === gamlaRader[0].momssats) ? angiven : null;
  const nyaRader = r.rader.map((d) => {
    const konto = String(d.konto ?? '').trim();
    if (!slaUppKonto(konto)) throw new Error(`${konto || 'Kontot'} finns inte i kontoplanen`);
    if (![0, 6, 12, 25].includes(Number(d.momssats))) throw new Error('Momsen måste vara 0, 6, 12 eller 25 %');
    const del = r.rader.length === 1 ? belopp : ore(Number(d.belopp));
    if (!del) throw new Error(`Beloppet på ${konto} saknas`);
    const moms = d.moms === null || d.moms === undefined ? null : ore(Number(d.moms));
    if (moms !== null && !(moms === 0 || (Math.sign(moms) === Math.sign(del) && Math.abs(moms) < Math.abs(del)))) {
      throw new Error(`Momsen på ${konto} ska vara mellan 0 och beloppet`);
    }
    return { konto, momssats: Number(d.momssats), belopp: del, moms };
  });
  const summa = ore(nyaRader.reduce((s, d) => s + d.belopp, 0));
  if (Math.abs(summa - belopp) > AVRUNDNING / (t.kronor?.kurs || 1)) throw new Error(`Kontona blir ${summa}, men beloppet är ${belopp}`);
  const delar = medMomsen(nyaRader, omvand);
  const gamla = medMomsen(gamlaRader, angiven);
  const huvud = delar[0];
  if (!huvud) throw new Error('Kontona tar ut varandra — det finns inget att bokföra');

  const uppgifter = (rad.uppgifter ?? {}) as Record<string, unknown>;
  const { data: profil } = await supabase.from('profiles').select('har_foretagskonto, redovisningsmetod').eq('id', userId).maybeSingle();
  const betalsatt = tolkaBetalsatt(profil?.har_foretagskonto ?? null);
  const vanligt = arKortkop({ uppgifter }) ? KREDITKORT : betalsatt && betalkonto(betalsattFor({ uppgifter }, betalsatt), rad.riktning);
  const bytt = r.motkonto && r.motkonto !== vanligt ? r.motkonto : null;
  // Företagskontot och privat är betalvägen, så att en betald faktura behåller sin betaldag.
  // Väntar fakturan på betalningen bokförs den direkt på det konto byrån väljer.
  const via = bytt && betalsatt && !arKortkop({ uppgifter }) ? betalvag(bytt) : null;
  const egen = { id: t.transaktionId, user_id: userId, riktning: rad.riktning as 'in' | 'ut', datum, uppgifter };
  const vantar = !!via && !!kontantfaktura(egen, profil?.redovisningsmetod)
    && !(await kandaBetaldagar(supabase, [egen])).get(t.transaktionId)?.betaldag;
  const nyVag = via && !vantar ? via : null;
  const motkonto = nyVag ? null : bytt;
  if (delar.some((d) => d.konto === (bytt ?? vanligt))) throw new Error(`${bytt ?? vanligt} är också betalkontot`);

  const sammaBelopp = Number(rad.belopp) === belopp;
  // Är bara kontot bytt står underlagets moms kvar
  const siffror = (d: Momsdel[]) => d.map((x) => `${x.momssats}:${x.belopp}:${x.moms}`).join('|');
  const sammaSiffror = sammaBelopp && siffror(delar) === siffror(gamla);
  const moms = sammaSiffror ? rad.moms : ore(delar.reduce((s, d) => s + (d.moms ?? 0), 0)) || null;
  const rattad = !sammaSiffror || uppgifter.rattad_av_byran === true;
  const medVag = nyVag ? medBetalvag(uppgifter, betalsatt!, nyVag) ?? {} : uppgifter;
  const nyaUppgifter = rattad ? { ...medVag, rattad_av_byran: true } : medVag;
  // Momsen i kronor räknas om med den nya momsen
  const kronor = sammaSiffror ? rad.kronor : null;

  const byten = ([
    ['datum', rad.datum, datum],
    ['förklaring', rad.beskrivning, beskrivning],
    ['motpart', rad.motpart, motpart],
    ['belopp', rad.belopp, belopp],
    ['konton', k?.konto ? radText(gamla) : null, radText(delar)],
    ['betalkonto', k?.motkonto ?? vanligt, bytt ?? vanligt],
    ['momsbelopp', rad.moms, moms],
  ] as [string, unknown, unknown][])
    .filter(([, fore, efter]) => String(fore ?? '') !== String(efter ?? ''))
    .map(([namn, fore, efter]) => `${namn} ${fore || '—'} → ${efter || '—'}`);
  const nu = new Date().toISOString();
  const logg = `${nu.slice(0, 10)}: Ändrat av byrån i Flöde${byten.length ? ` (${byten.join(', ')})` : ''}`;

  const { error: uFel } = await supabase.from('transaktioner').update({
    datum, beskrivning: beskrivning || null, motpart: motpart || null, belopp, moms, kronor, uppgifter: nyaUppgifter,
    anteckning: [rad.anteckning, logg].filter(Boolean).join('\n'),
  }).eq('id', t.transaktionId).eq('user_id', userId);
  if (uFel) throw new Error(`Kunde inte spara ändringen: ${uFel.message}`);

  // Bokförs direkt med byråns val; en tidigare verifikation byts ut
  let momsdelar: Momsdel[] | null = null;
  try {
    if (delar.length > 1) {
      // Delarna sparas i kronor, som när AI:n delar upp (provaSvaret i ../kontera)
      const kurs = (await raknaOmTillKronor(supabase, {
        id: t.transaktionId, datum, belopp, moms, valuta: rad.valuta, uppgifter: nyaUppgifter, kronor,
      })).kronor?.kurs ?? 1;
      momsdelar = delar.map((d) => ({ ...d, belopp: ore(d.belopp * kurs), moms: d.moms === null ? null : ore(d.moms * kurs) }));
    }
    await valjKonto(supabase, userId, t.transaktionId, huvud.konto, huvud.momssats, motkonto ?? undefined, momsdelar, omvand);
  } catch (err) {
    // Gick det inte att bokföra ska transaktionen stå som förut
    const { datum, beskrivning, motpart, belopp, moms, kronor, anteckning, uppgifter } = rad;
    await supabase.from('transaktioner').update({ datum, beskrivning, motpart, belopp, moms, kronor, anteckning, uppgifter })
      .eq('id', t.transaktionId).eq('user_id', userId);
    throw err;
  }

  // Körningen visar det som nu är bokfört
  const [{ data: ny }, { data: ver }] = await Promise.all([
    supabase.from('transaktioner').select('kronor').eq('id', t.transaktionId).maybeSingle(),
    supabase.from('verifikationer').select('datum, betalning, verifikation_rader(radnr, konto, kontonamn, belopp, borttagen)')
      .eq('transaktion_id', t.transaktionId).eq('user_id', userId).order('betalning'),
  ]);
  type VerRad = { radnr: number; konto: string; kontonamn: string | null; belopp: number; borttagen: boolean };
  const visa = (rader: VerRad[]) => [...rader].filter((x) => !x.borttagen).sort((a, b) => a.radnr - b.radnr)
    .map((x) => ({ konto: x.konto, kontonamn: x.kontonamn ?? '', belopp: Number(x.belopp) }));
  const vers = (ver ?? []) as { datum: string; betalning: boolean; verifikation_rader: VerRad[] }[];

  Object.assign(t, { datum, beskrivning, motpart, belopp, uppgifter: nyaUppgifter, moms: moms ?? 0, kronor: ny?.kronor ?? null, fel: null, godkand: null, andrad: { at: nu } });
  t.kontering = {
    motivering: '', regler: [],
    ...(k ?? {}),
    konto: huvud.konto, kontonamn: kontonamn(huvud.konto), momssats: huvud.momssats, momsdelar, motkonto,
    omvand: omvandFor(huvud.konto, omvand), flaggor: [], omdome: 'gron',
  };
  t.verifikation = vers[0] ? visa(vers[0].verifikation_rader ?? []) : null;
  t.faktura = vers[1] ? { datum: vers[0].datum, betalning: { datum: vers[1].datum, rader: visa(vers[1].verifikation_rader ?? []) } } : null;

  const { error: sFel } = await supabase.from('kontering_prov').update({ resultat }).eq('id', radId);
  if (sFel) throw new Error(`Ändringen bokfördes, men körningen kunde inte uppdateras: ${sFel.message}`);
}

/**
 * Byrån raderar transaktioner som inte ska bokföras. Transaktionen tas bort,
 * och med den konteringarna, verifikationerna, kopplingarna och anteckningarna
 * (on delete cascade). Den försvinner också ur körningen. Körs filen om kommer
 * den tillbaka. Svarar med hur många som raderades.
 */
export async function raderaTransaktioner(
  supabase: SupabaseClient, userId: string, valda: { id: string; fil: string; nr: number }[],
): Promise<number> {
  const radIds = [...new Set(valda.map((v) => v.id))];
  const { data, error } = await supabase.from('kontering_prov').select('id, resultat, jamfor_med').eq('user_id', userId).in('id', radIds);
  if (error) throw new Error(`Kunde inte läsa körningen: ${error.message}`);
  const rader = new Map((data ?? []).map((r) => [r.id as string, r as { id: string; resultat: Resultat | null; jamfor_med: string | null }]));

  const txIds = new Set<string>();
  for (const v of valda) {
    const rad = rader.get(v.id);
    const t = rad?.resultat?.filer.find((f) => f.fil === v.fil)?.transaktioner.find((x) => x.nr === v.nr);
    if (!rad || !t) throw new Error('En av transaktionerna finns inte i körningen — ladda om sidan');
    if (rad.jamfor_med) throw new Error('En jämförelse är inte bokförd — det finns inget att radera');
    if (!t.transaktionId) throw new Error(`${t.datum ?? 'Utan datum'} ${t.belopp} ${t.motpart || t.beskrivning || ''} är ingen egen transaktion i bokföringen och kan inte raderas`.trim());
    txIds.add(t.transaktionId);
  }

  const ids = [...txIds];
  for (let i = 0; i < ids.length; i += 200) {
    const { error: dFel } = await supabase.from('transaktioner').delete().eq('user_id', userId).in('id', ids.slice(i, i + 200));
    if (dFel) throw new Error(`Kunde inte radera transaktionerna: ${dFel.message}`);
  }

  for (const rad of rader.values()) {
    if (!rad.resultat) continue;
    for (const f of rad.resultat.filer) f.transaktioner = f.transaktioner.filter((t) => !t.transaktionId || !txIds.has(t.transaktionId));
    const { error: uFel } = await supabase.from('kontering_prov').update({ resultat: rad.resultat }).eq('id', rad.id);
    if (uFel) throw new Error(`Transaktionerna raderades, men körningen kunde inte uppdateras: ${uFel.message}`);
  }
  return ids.length;
}

/**
 * Tar bort en körning ur listan. En del som inte är klar avbryts hos
 * leverantören. Det som redan skrivits till bokföringen ligger kvar.
 */
export async function raderaProv(supabase: SupabaseClient, userId: string, korning: string): Promise<void> {
  const { data, error } = await supabase.from('kontering_prov').select('id, status, modell, openai_id, filer').eq('user_id', userId).eq('korning', korning);
  if (error) throw new Error(`Kunde inte läsa körningen: ${error.message}`);
  for (const r of (data ?? []) as Pick<Provrad, 'id' | 'status' | 'modell' | 'openai_id' | 'filer'>[]) {
    if (r.status === 'skickad' && r.openai_id) await leverantor(r.modell).avbryt(r.openai_id).catch(() => {});
    if (r.status === 'skickad' || r.status === 'forbereder') await raderaFiler(r.modell, r.filer ?? []);
  }
  const { error: dFel } = await supabase.from('kontering_prov').delete().eq('user_id', userId).eq('korning', korning);
  if (dFel) throw new Error(`Kunde inte ta bort körningen: ${dFel.message}`);
}
