import type { SupabaseClient } from '@supabase/supabase-js';
import { sendViaGmail } from '@/lib/emails/send-via-gmail';
import { LANK_DAGAR, personligLank } from '@/lib/kundfragor/lank';
import { PAMINN_EFTER, dagarSedan, mejlmall, mottagare } from '@/lib/kundfragor/utskick';
import { arVarAdress } from '@/lib/underlag/var-fil';
import { lasFakta } from './fakta';
import { allaFragor } from './fragor';
import { Svarsfel, provaSvar, type BesvaradFraga, type Bokslutsfraga, type Bokslutssvar, type Falt } from './typer';

/**
 * Frågorna inför bokslutet på servern: vilka kunden ska ha, svaren, och
 * mejlet med länken. Svaren samlas bara in. Inget bokförs här och ingen AI
 * läser dem — bokslutsposterna räknas fram och godkänns i nästa steg.
 */

/** Året vi samlar in uppgifter för: det gångna, och från november det som snart är slut. */
export function bokslutsar(idag = new Date()): number {
  return idag.getMonth() >= 10 ? idag.getFullYear() : idag.getFullYear() - 1;
}

interface Bokslutsrad { dolda: string[]; skickad_at: string | null; till_email: string | null; paminnelser: number }

async function lasRad(supabase: SupabaseClient, userId: string, ar: number): Promise<Bokslutsrad | null> {
  const { data, error } = await supabase.from('bokslut').select('dolda, skickad_at, till_email, paminnelser').eq('user_id', userId).eq('ar', ar).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa bokslutet: ${error.message}`);
  return data as Bokslutsrad | null;
}

async function skapaRad(supabase: SupabaseClient, userId: string, ar: number) {
  const { error } = await supabase.from('bokslut').upsert({ user_id: userId, ar }, { onConflict: 'user_id,ar', ignoreDuplicates: true });
  if (error) throw new Error(`Kunde inte skapa bokslutet: ${error.message}`);
}

/** Det senaste svaret på varje fråga. */
async function lasSvar(supabase: SupabaseClient, userId: string, ar: number): Promise<Map<string, { svar: Bokslutssvar; at: string }>> {
  const ut = new Map<string, { svar: Bokslutssvar; at: string }>();
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await supabase.from('bokslut_svar').select('fraga_id, svar, created_at')
      .eq('user_id', userId).eq('ar', ar).order('created_at').order('id').range(fran, fran + 999);
    if (error) throw new Error(`Kunde inte läsa svaren: ${error.message}`);
    for (const r of data ?? []) ut.set(r.fraga_id, { svar: r.svar as Bokslutssvar, at: r.created_at });
    if ((data ?? []).length < 1000) return ut;
  }
}

async function lasLage(supabase: SupabaseClient, userId: string, ar: number) {
  const [{ fakta, varningar }, rad, svar] = await Promise.all([lasFakta(supabase, userId, ar), lasRad(supabase, userId, ar), lasSvar(supabase, userId, ar)]);
  const dolda = new Set(rad?.dolda ?? []);
  const fragor = allaFragor(fakta).filter((f) => f.varfor || svar.has(f.id));
  return { fragor, rad, svar, dolda, varningar };
}

const tillKunden = ({ varfor: _, ...f }: Bokslutsfraga, svar: Bokslutssvar | null): BesvaradFraga => ({ ...f, svar });

/** Frågorna som kunden ser dem. Tomt tills byrån har skickat dem, utom i byråns förhandsvisning. */
export async function kundensBokslutsfragor(supabase: SupabaseClient, userId: string, { forhandsvisning = false, ar = bokslutsar() } = {}): Promise<{ ar: number; fragor: BesvaradFraga[] }> {
  if (!forhandsvisning && !(await lasRad(supabase, userId, ar))?.skickad_at) return { ar, fragor: [] };
  const { fragor, svar, dolda } = await lasLage(supabase, userId, ar);
  return { ar, fragor: fragor.filter((f) => !dolda.has(f.id)).map((f) => tillKunden(f, svar.get(f.id)?.svar ?? null)) };
}

/** Frågan, om kunden har fått den. */
async function kundensFraga(supabase: SupabaseClient, userId: string, id: string): Promise<{ ar: number; fraga: BesvaradFraga }> {
  const { ar, fragor } = await kundensBokslutsfragor(supabase, userId);
  const fraga = fragor.find((f) => f.id === id);
  if (!fraga) throw new Svarsfel('Frågan behövs inte längre. Du kan gå vidare.');
  return { ar, fraga };
}

/** Filfältet som kunden laddar upp till. */
export async function filfalt(supabase: SupabaseClient, userId: string, frageId: string, faltId: string): Promise<Falt> {
  const { fraga } = await kundensFraga(supabase, userId, frageId);
  const falt = fraga.val.flatMap((v) => v.falt ?? []).find((f) => f.id === faltId && f.typ === 'fil');
  if (!falt) throw new Svarsfel('Frågan tar inte emot någon fil. Ladda om sidan och försök igen.');
  return falt;
}

/** Sparar kundens svar som en ny rad. De tidigare svaren finns kvar. */
export async function sparaBokslutssvar(supabase: SupabaseClient, userId: string, id: string, svar: Bokslutssvar): Promise<void> {
  const { ar, fraga } = await kundensFraga(supabase, userId, id);
  const provat = provaSvar(fraga, svar);

  // Bara filer som är kundens egna
  const filfalten = (fraga.val.find((v) => v.text === provat.val)?.falt ?? []).filter((f) => f.typ === 'fil' && provat.falt?.[f.id]);
  const ids = filfalten.flatMap((f) => provat.falt![f.id] as string[]);
  if (ids.length) {
    if (ids.some((x) => !/^[0-9a-f-]{36}$/i.test(x))) throw new Svarsfel('Filen gick inte att spara. Försök igen.');
    const { data, error } = await supabase.from('bokforing_underlag').select('id').eq('user_id', userId).in('id', ids);
    if (error) throw new Error(error.message);
    if (new Set((data ?? []).map((x) => x.id)).size !== new Set(ids).size) throw new Svarsfel('Filen gick inte att spara. Försök igen.');
  }

  const { error } = await supabase.from('bokslut_svar').insert({ user_id: userId, ar, fraga_id: id, fraga: fraga.fraga, svar: provat });
  if (error) throw new Error(`Kunde inte spara svaret: ${error.message}`);
}

// ---------- byrån ----------

export interface ByransFraga extends BesvaradFraga { varfor?: string; dold: boolean; besvaradAt: string | null }
export interface ByransVy {
  ar: number;
  skickadAt: string | null;
  tillEmail: string | null;
  paminnelser: number;
  varningar: string[];
  fragor: ByransFraga[];
  /** Filernas namn, efter id. */
  filer: Record<string, string>;
}

export async function byransVy(supabase: SupabaseClient, userId: string, ar = bokslutsar()): Promise<ByransVy> {
  const { fragor, rad, svar, dolda, varningar } = await lasLage(supabase, userId, ar);
  const ids = [...new Set([...svar.values()].flatMap((s) => Object.values(s.svar.falt ?? {})
    .flatMap((v) => (Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : []))))];
  const { data: filer, error } = ids.length
    ? await supabase.from('bokforing_underlag').select('id, file_name').eq('user_id', userId).in('id', ids)
    : { data: [], error: null };
  if (error) throw new Error(error.message);
  return {
    ar, varningar: varningar.map((v) => v.text), skickadAt: rad?.skickad_at ?? null, tillEmail: rad?.till_email ?? null, paminnelser: rad?.paminnelser ?? 0,
    fragor: fragor.map((f) => ({ ...f, svar: svar.get(f.id)?.svar ?? null, besvaradAt: svar.get(f.id)?.at ?? null, dold: dolda.has(f.id) })),
    filer: Object.fromEntries((filer ?? []).map((f) => [f.id as string, f.file_name as string])),
  };
}

/** En kund i listan på bokslutssidan. */
export interface Oversiktsrad {
  userId: string;
  namn: string;
  foretag: string | null;
  epost: string | null;
  /** Frågorna kunden har eller får. */
  antal: number;
  svarade: number;
  /** Svar som någon på byrån måste läsa: "Jag vet inte" och egna svar. */
  attLasa: number;
  skickadAt: string | null;
  paminnelser: number;
  /** Sådant att kolla innan frågorna skickas. */
  kolla: string[];
}

/** De som betalar eller faktureras. Avslutade konton ska inte få några frågor. */
const KUNDSTATUSAR = ['active', 'invoice', 'past_due', 'trialing'];
/** Varje kund är ett tiotal läsningar, så inte alla på en gång. */
const SAMTIDIGT = 8;

/** Alla kunder med hur långt de kommit. Läser bara. */
export async function bokslutsoversikt(supabase: SupabaseClient, ar = bokslutsar()): Promise<{ ar: number; kunder: Oversiktsrad[] }> {
  const { data, error } = await supabase.from('profiles').select('id, email, full_name, company_name').in('subscription_status', KUNDSTATUSAR).limit(1000);
  if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`);
  const kunder: Oversiktsrad[] = [];
  const ko = [...(data ?? [])];
  await Promise.all(Array.from({ length: SAMTIDIGT }, async () => {
    for (let p = ko.shift(); p; p = ko.shift()) {
      const foretag = p.company_name?.trim() || null;
      const bas = { userId: p.id as string, namn: p.full_name?.trim() || foretag || p.email || 'Utan namn', foretag, epost: p.email as string | null };
      try {
        const { fragor, rad, svar, dolda, varningar } = await lasLage(supabase, bas.userId, ar);
        const aktiva = fragor.filter((f) => !dolda.has(f.id));
        const besvarade = aktiva.flatMap((f) => svar.get(f.id)?.svar ?? []);
        kunder.push({
          ...bas, antal: aktiva.length, svarade: besvarade.length, attLasa: besvarade.filter((s) => s.vetEj || s.eget !== undefined).length,
          skickadAt: rad?.skickad_at ?? null, paminnelser: rad?.paminnelser ?? 0, kolla: varningar.map((v) => v.kort),
        });
      } catch (err) {
        // En kund som inte går att läsa ska synas, inte stoppa listan
        console.error('[bokslut] oversikt', bas.userId, err instanceof Error ? err.message : err);
        kunder.push({ ...bas, antal: 0, svarade: 0, attLasa: 0, skickadAt: null, paminnelser: 0, kolla: ['Gick inte att läsa'] });
      }
    }
  }));
  return { ar, kunder: kunder.sort((a, b) => a.namn.localeCompare(b.namn, 'sv')) };
}

/** Tar bort en fråga för kunden, eller lägger tillbaka den. */
export async function doljFraga(supabase: SupabaseClient, userId: string, id: string, dold: boolean, ar = bokslutsar()): Promise<void> {
  await skapaRad(supabase, userId, ar);
  const dolda = new Set((await lasRad(supabase, userId, ar))?.dolda ?? []);
  if (dold) dolda.add(id); else dolda.delete(id);
  const { error } = await supabase.from('bokslut').update({ dolda: [...dolda] }).eq('user_id', userId).eq('ar', ar);
  if (error) throw new Error(`Kunde inte spara: ${error.message}`);
}

// ---------- mejlet ----------

export function bokslutsmejl(fornamn: string | null, ar: number, antal: number, paminnelse: boolean, lank: string): { subject: string; html: string } {
  const rubrik = paminnelse ? `Vi väntar på dina svar inför bokslutet` : `Frågor inför bokslutet för ${ar}`;
  const kvar = antal === 1 ? 'en fråga' : `${antal} frågor`;
  return {
    subject: paminnelse ? `Påminnelse: frågor inför bokslutet för ${ar}` : rubrik,
    html: mejlmall({
      rubrik, fornamn, lank,
      text: paminnelse
        ? `Du har ${kvar} kvar. Vi behöver svaren för att kunna göra ditt bokslut för ${ar}. Det du redan svarat är sparat.`
        : `Nu ska vi göra ditt bokslut för ${ar}. Vi har ${kvar} om sådant som inte syns i bokföringen, och de flesta svarar du på med ett tryck.`,
      knapp: 'Svara på frågorna',
      fot: `Du behöver inte logga in. Länken är personlig och gäller i ${LANK_DAGAR} dagar, så skicka den inte vidare. Dina svar sparas efter hand, så du kan ta en paus och fortsätta senare. Är det något du inte vet trycker du på "Jag vet inte", så löser vi det.`,
    }),
  };
}

const obesvarade = (fragor: BesvaradFraga[]) => fragor.filter((f) => !f.svar).length;

/** Mejlet och frågorna precis som kunden får dem. Inget skickas eller sparas. */
export async function forhandsvisaBokslut(supabase: SupabaseClient, userId: string) {
  const [{ email, fornamn }, { ar, fragor }] = await Promise.all([mottagare(supabase, userId), kundensBokslutsfragor(supabase, userId, { forhandsvisning: true })]);
  return { ar, fragor, mejl: { till: email, ...bokslutsmejl(fornamn, ar, obesvarade(fragor), false, '#') } };
}

/** Skickar länken till kunden. Går bara en gång per bokslut; sedan sköter påminnelserna resten. */
export async function skickaBokslutsfragor(supabase: SupabaseClient, userId: string): Promise<{ till: string; antal: number }> {
  const { email, fornamn } = await mottagare(supabase, userId);
  // Lokalt pekar länken på den egna datorn (personligLank), så därifrån går det bara att prova på oss själva
  if (process.env.NODE_ENV !== 'production' && !arVarAdress(email)) throw new Error('Skicka från app.enklabokslut.se/admin. Härifrån fungerar inte länken för kunden.');
  const { ar, fragor } = await kundensBokslutsfragor(supabase, userId, { forhandsvisning: true });
  const antal = obesvarade(fragor);
  if (!antal) throw new Error('Det finns inga frågor att skicka.');
  await skapaRad(supabase, userId, ar);
  // skickad_at är låset: två tryck på Skicka ger ett mejl
  const { data: tagen, error } = await supabase.from('bokslut').update({ skickad_at: new Date().toISOString(), till_email: email, paminnelser: 0, paminnelse_at: null })
    .eq('user_id', userId).eq('ar', ar).is('skickad_at', null).select('ar');
  if (error) throw new Error(`Kunde inte skicka frågorna: ${error.message}`);
  if (!tagen?.length) throw new Error('Frågorna är redan skickade.');
  const { subject, html } = bokslutsmejl(fornamn, ar, antal, false, personligLank(userId, 'bokslut'));
  if (!(await sendViaGmail({ to: email, subject, html, kind: 'bokslutsfragor' }))) {
    await supabase.from('bokslut').update({ skickad_at: null, till_email: null }).eq('user_id', userId).eq('ar', ar);
    throw new Error('Mejlet kunde inte skickas. Försök igen om en stund.');
  }
  return { till: email, antal };
}

/** Påminnelserna som ska gå i dag, efter lika många dagar som för de andra frågorna. */
export async function paminnOmBokslut(supabase: SupabaseClient, { torrkorning = false } = {}): Promise<{ skickade: string[]; fel: string[] }> {
  const ar = bokslutsar();
  const { data, error } = await supabase.from('bokslut').select('user_id, skickad_at, paminnelser').eq('ar', ar)
    .not('skickad_at', 'is', null).lt('paminnelser', PAMINN_EFTER.length).limit(1000);
  if (error) throw new Error(error.message);
  const ut = { skickade: [] as string[], fel: [] as string[] };
  for (const b of data ?? []) {
    if (dagarSedan(b.skickad_at) < PAMINN_EFTER[b.paminnelser]) continue;
    try {
      const svar = await lasSvar(supabase, b.user_id, ar);
      // Den som är mitt i att svara får vara i fred ett dygn
      if ([...svar.values()].some((s) => Date.now() - Date.parse(s.at) < 86_400_000)) continue;
      const antal = obesvarade((await kundensBokslutsfragor(supabase, b.user_id)).fragor);
      if (!antal) continue;
      if (torrkorning) { ut.skickade.push(b.user_id); continue; }
      const { email, fornamn } = await mottagare(supabase, b.user_id);
      const { data: tagen } = await supabase.from('bokslut').update({ paminnelser: b.paminnelser + 1, paminnelse_at: new Date().toISOString() })
        .eq('user_id', b.user_id).eq('ar', ar).eq('paminnelser', b.paminnelser).select('ar');
      if (!tagen?.length) continue;
      const { subject, html } = bokslutsmejl(fornamn, ar, antal, true, personligLank(b.user_id, 'bokslut'));
      if (await sendViaGmail({ to: email, subject, html, kind: 'bokslutsfragor_paminnelse' })) ut.skickade.push(b.user_id);
      else {
        await supabase.from('bokslut').update({ paminnelser: b.paminnelser }).eq('user_id', b.user_id).eq('ar', ar);
        ut.fel.push(`${b.user_id}: mejlet gick inte iväg`);
      }
    } catch (err) {
      ut.fel.push(`${b.user_id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return ut;
}
