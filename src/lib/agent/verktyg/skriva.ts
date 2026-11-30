import type { SupabaseClient } from '@supabase/supabase-js';
import { callScript } from '@/lib/emails/send-via-gmail';
import { normalizePhone } from '@/lib/sms/phone';
import { sendSms } from '@/lib/sms/twilio';
import { markeraNyInfo } from '@/lib/underlag/agent-andringar';
import { agentSkickar } from '../brytare';
import type { Jobb } from '../ko';
import { arUuid } from './person';

/**
 * Agentens skrivverktyg. Allt går till tabeller som redan visas i
 * adminpanelen: ärenden, anteckningar, mejlutkast och sms-utkast. Så länge
 * AGENT_SKICKA inte är på blir mejl och sms utkast som Erik godkänner.
 */

export interface Ctx { jobb: Jobb; sessionId: string }

const text = (v: unknown, max = 10_000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const datum = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Ingen markdown, inga typografiska tecken: mejlen och sms:en är ren text. */
function renText(s: string): string {
  return s
    .replace(/[–—]/g, '-')
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
}

// ---------- Ärenden ----------

export async function arende(supabase: SupabaseClient, ctx: Ctx, in_: Record<string, unknown>) {
  const atgard = in_.atgard;
  const nu = new Date().toISOString();

  if (atgard === 'skapa') {
    const titel = text(in_.titel, 200);
    const personKey = text(in_.person_key, 200).toLowerCase();
    if (!titel) throw new Error('titel krävs');
    if (!personKey) throw new Error('person_key krävs (kundens mejl i gemener, eller telefonnumret)');
    const ref = text(in_.ref, 200) || `agent:${ctx.jobb.id}`;
    const { data, error } = await supabase.from('arenden').upsert({
      titel,
      beskrivning: text(in_.beskrivning, 2000) || null,
      datum: datum(in_.datum),
      person_key: personKey,
      person_namn: text(in_.person_namn, 200) || null,
      kalla: 'agent',
      kalla_ref: ref,
    }, { onConflict: 'kalla,kalla_ref,titel', ignoreDuplicates: true }).select('id');
    if (error) throw new Error(error.message);
    return data?.length ? `Ärendet skapat (id ${data[0].id}).` : 'Ärendet fanns redan (samma ref och titel), inget nytt skapades.';
  }

  const id = in_.id;
  if (!arUuid(id)) throw new Error('id krävs för att ändra ett ärende');

  if (atgard === 'uppdatera') {
    const andring: Record<string, unknown> = { updated_at: nu, ai_kollad_at: nu };
    if (typeof in_.titel === 'string') andring.titel = text(in_.titel, 200);
    if (typeof in_.beskrivning === 'string') andring.beskrivning = text(in_.beskrivning, 2000) || null;
    if (in_.datum !== undefined) andring.datum = datum(in_.datum);
    if (typeof in_.motivering === 'string') andring.ai_motivering = text(in_.motivering, 1000);
    if (in_.osaker === true) andring.ai_status = 'osaker';
    if (in_.osaker === false) andring.ai_status = null;
    const { data, error } = await supabase.from('arenden').update(andring).eq('id', id).eq('status', 'oppen').select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Ärendet finns inte eller är redan stängt. Stängda ärenden rörs inte.');
    return 'Ärendet uppdaterat.';
  }

  if (atgard === 'stang') {
    const motivering = text(in_.motivering, 1000);
    if (!motivering) throw new Error('motivering krävs: vad hände och när');
    const { data, error } = await supabase.from('arenden').update({
      status: 'klar', klar_at: nu, ai_status: null, ai_motivering: motivering, ai_kollad_at: nu, updated_at: nu,
    }).eq('id', id).eq('status', 'oppen').select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Ärendet finns inte eller är redan stängt.');
    return 'Ärendet stängt.';
  }

  throw new Error('atgard måste vara skapa, uppdatera eller stang');
}

// ---------- Anteckningar ----------

export async function anteckna(supabase: SupabaseClient, in_: Record<string, unknown>) {
  const t = text(in_.text, 2000);
  if (!t) throw new Error('text krävs');
  const omfang = in_.omfang === 'generell' ? 'generell' : 'kund';
  const email = text(in_.email, 200).toLowerCase() || null;
  const telefon = normalizePhone(text(in_.telefon, 40)) || null;
  if (omfang === 'kund' && !email && !telefon) throw new Error('En kundanteckning behöver email eller telefon');
  const { data, error } = await supabase.from('ai_anteckningar').insert({
    text: t, omfang, email, telefon, person_namn: text(in_.person_namn, 200) || null,
  }).select('id').single();
  if (error) throw new Error(error.message);
  return `Anteckningen sparad (id ${data.id}).`;
}

export async function taBortAnteckning(supabase: SupabaseClient, in_: Record<string, unknown>) {
  if (!arUuid(in_.id)) throw new Error('id krävs');
  const { data, error } = await supabase.from('ai_anteckningar').delete().eq('id', in_.id).select('id');
  if (error) throw new Error(error.message);
  return data?.length ? 'Anteckningen borttagen.' : 'Ingen anteckning med det id:t.';
}

// ---------- Flöde ----------

export async function markeraNyInfoVerktyg(supabase: SupabaseClient, in_: Record<string, unknown>) {
  const ids = (Array.isArray(in_.underlag_ids) ? in_.underlag_ids : []).filter(arUuid);
  if (!ids.length) throw new Error('underlag_ids krävs (en lista med underlagens id)');
  if (!text(in_.motivering)) throw new Error('motivering krävs: vilket mejl eller sms svarar på vilken fråga');
  const { data: finns } = await supabase.from('bokforing_underlag').select('id, user_id').in('id', ids);
  if ((finns ?? []).length !== ids.length) throw new Error('Något av underlagen finns inte.');
  if (new Set((finns ?? []).map((u) => u.user_id)).size > 1) throw new Error('Underlagen tillhör olika kunder. Markera en kund i taget.');
  await markeraNyInfo(supabase, ids);
  return `${ids.length} underlag markerade med ny info från kunden. De körs om i Flöde med kundens svar.`;
}

// ---------- Mejl ----------

/**
 * Skickar agenten själv? Bara när AGENT_SKICKA är på, och aldrig i chatten:
 * där blir det ett utkastkort som Erik eller pappa läser, ändrar och skickar.
 */
const skickarSjalv = (ctx: Ctx) => agentSkickar() && ctx.jobb.typ !== 'chatt' && ctx.jobb.typ !== 'manuell';

export async function skrivMejl(supabase: SupabaseClient, ctx: Ctx, in_: Record<string, unknown>) {
  const till = text(in_.till, 200).toLowerCase();
  const brod = renText(text(in_.text, 20_000));
  if (!till.includes('@')) throw new Error('till krävs (mejladress)');
  if (!brod) throw new Error('text krävs');
  if (till.endsWith('@enklabokslut.se')) throw new Error('Skriv inte till byråns egna adresser.');

  // Svar i tråden om vi svarar på ett mejl
  let threadId: string | null = null;
  let svarPa: string | null = null;
  let amne = text(in_.amne, 300) || null;
  if (typeof in_.svar_pa_message_id === 'string' && in_.svar_pa_message_id) {
    const { data: m } = await supabase.from('mail_messages').select('gmail_message_id, gmail_thread_id, subject')
      .eq('gmail_message_id', in_.svar_pa_message_id).maybeSingle();
    if (!m) throw new Error('Mejlet att svara på finns inte i mejlarkivet. Kontrollera gmail_message_id, eller skicka som nytt mejl utan svar_pa_message_id.');
    threadId = m.gmail_thread_id as string;
    svarPa = m.gmail_message_id as string;
    amne ??= (m.subject as string | null) ?? null;
  }

  // Triggern slänger andra väntande utkast till samma adress: säg till i stället för att skriva över
  const { data: befintliga } = await supabase.from('mejl_utkast').select('id, kalla, amne, text')
    .eq('status', 'draft').neq('kalla', 'egen').ilike('till_email', till);
  if (befintliga?.length && in_.ersatt !== true) {
    return JSON.stringify({
      sparat: false,
      orsak: 'Det finns redan ett väntande utkast till adressen. Ett nytt utkast ersätter det. Skriv ihop allt till ett mejl och anropa igen med ersatt: true.',
      befintliga: befintliga.map((b) => ({ id: b.id, kalla: b.kalla, amne: b.amne, text: String(b.text).slice(0, 3000) })),
    });
  }

  const { data: rad, error } = await supabase.from('mejl_utkast').insert({
    till_email: till, amne, text: brod, gmail_thread_id: threadId, svar_pa_message_id: svarPa, kalla: 'agent',
  }).select('id, status').single();
  if (error) throw new Error(error.message);
  if (rad.status !== 'draft') return 'Utkastet sparades inte: det finns ett nyare mejl från kunden som ett annat utkast svarar på.';

  if (!skickarSjalv(ctx)) {
    return ctx.jobb.typ === 'chatt' || ctx.jobb.typ === 'manuell'
      ? `Utkast sparat (id ${rad.id}). Det visas som ett kort i chatten, där Erik eller pappa kan ändra och skicka det. Det finns också i inkorgen.`
      : `Utkast sparat (id ${rad.id}). Det skickas när Erik eller pappa godkänner det i inkorgen.`;
  }

  // Skicka själv: samma steg som Skicka-knappen i inkorgen
  const { data: tagen } = await supabase.from('mejl_utkast').update({ status: 'sending', updated_at: new Date().toISOString() })
    .eq('id', rad.id).eq('status', 'draft').select('id').maybeSingle();
  if (!tagen) return `Utkast sparat (id ${rad.id}), men det hanteras redan av någon annan.`;
  const res = await callScript(svarPa
    ? { action: 'reply', messageId: svarPa, text: brod, attachments: [] }
    : { action: 'compose', to: till, subject: amne || 'Enkla Bokslut', text: brod, attachments: [] });
  if (!res.ok) {
    await supabase.from('mejl_utkast').update({ status: 'draft', fel: res.error ?? 'Okänt fel' }).eq('id', rad.id);
    throw new Error(`Mejlet kunde inte skickas (${res.error ?? 'okänt fel'}). Det ligger kvar som utkast i inkorgen.`);
  }
  await supabase.from('mejl_utkast').update({ status: 'sent', sent_at: new Date().toISOString(), fel: null }).eq('id', rad.id);
  return `Mejlet skickat till ${till}.`;
}

// ---------- Sms ----------

const SMS_MAX = 1600;

export async function skrivSms(supabase: SupabaseClient, ctx: Ctx, in_: Record<string, unknown>) {
  const to = normalizePhone(text(in_.telefon, 40));
  const brod = renText(text(in_.text, SMS_MAX));
  if (!to) throw new Error('telefon går inte att tolka');
  if (!brod) throw new Error('text krävs');

  const { data: optout } = await supabase.from('sms_optouts').select('phone').eq('phone', to).maybeSingle();
  if (optout) throw new Error('Numret har avregistrerat sig från sms (STOPP). Inget skrevs.');

  const { data: profil } = await supabase.from('sms_messages').select('user_id').eq('phone', to).not('user_id', 'is', null).limit(1).maybeSingle();
  const userId = (profil?.user_id as string | undefined) ?? null;

  if (!skickarSjalv(ctx)) {
    const { data, error } = await supabase.from('sms_messages').insert({
      phone: to, direction: 'out', body: brod, kind: 'agent', status: 'draft', user_id: userId,
    }).select('id').single();
    if (error) throw new Error(error.message);
    return ctx.jobb.typ === 'chatt' || ctx.jobb.typ === 'manuell'
      ? `Sms-utkast sparat (id ${data.id}). Det visas som ett kort i chatten, där Erik eller pappa kan ändra och skicka det. Det finns också i inkorgen.`
      : `Sms-utkast sparat (id ${data.id}). Det skickas när Erik eller pappa godkänner det i inkorgen.`;
  }

  const { data: row, error } = await supabase.from('sms_messages').insert({
    phone: to, direction: 'out', body: brod, kind: 'agent', status: 'sending', user_id: userId,
  }).select('id').single();
  if (error) throw new Error(error.message);
  try {
    const sid = await sendSms({ to, body: brod });
    await supabase.from('sms_messages').update({ status: 'sent', twilio_sid: sid, error: null }).eq('id', row.id);
    return `Sms skickat till ${to}.`;
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    await supabase.from('sms_messages').update({ status: 'failed', error: m }).eq('id', row.id);
    throw new Error(`Sms:et kunde inte skickas: ${m}`);
  }
}

// ---------- Förslag om underlag ----------

const ATGARDER = ['till_ovrigt', 'till_underlag', 'byt_fil', 'andra_ar', 'ta_bort'] as const;

export async function foreslaUnderlagsandring(supabase: SupabaseClient, ctx: Ctx, in_: Record<string, unknown>) {
  const atgard = in_.atgard as (typeof ATGARDER)[number];
  if (!ATGARDER.includes(atgard)) throw new Error(`atgard måste vara ${ATGARDER.join(', ')}`);
  if (!arUuid(in_.underlag_id)) throw new Error('underlag_id krävs');
  const motivering = text(in_.motivering, 2000);
  if (!motivering) throw new Error('motivering krävs: vad kunden skrev och varför ändringen behövs');

  const { data: u } = await supabase.from('bokforing_underlag').select('id, user_id, sender_email, namn, file_name').eq('id', in_.underlag_id).maybeSingle();
  if (!u) throw new Error('Underlaget finns inte');

  const data: Record<string, unknown> = {};
  if (atgard === 'byt_fil') {
    if (!arUuid(in_.ny_underlag_id)) throw new Error('ny_underlag_id krävs för byt_fil (den nya filen är redan ett eget underlag)');
    const { data: ny } = await supabase.from('bokforing_underlag').select('id, user_id').eq('id', in_.ny_underlag_id).maybeSingle();
    if (!ny) throw new Error('Den nya filen finns inte');
    if (ny.user_id !== u.user_id) throw new Error('Den nya filen tillhör en annan kund');
    data.ny_underlag_id = ny.id;
  }
  if (atgard === 'andra_ar') {
    const ar = Number(in_.ar);
    if (!Number.isInteger(ar) || ar < 2000 || ar > 2100) throw new Error('ar krävs för andra_ar');
    data.ar = ar;
  }

  // Samma förslag två gånger behövs inte
  const { data: finns } = await supabase.from('agent_forslag').select('id').eq('status', 'vantar')
    .eq('underlag_id', u.id).eq('atgard', atgard).limit(1).maybeSingle();
  if (finns) return `Det finns redan ett väntande förslag om samma sak (id ${finns.id}).`;

  let personNamn: string | null = null;
  let personKey: string | null = (u.sender_email as string | null)?.toLowerCase() ?? null;
  if (u.user_id) {
    const { data: p } = await supabase.from('profiles').select('email, full_name').eq('id', u.user_id).maybeSingle();
    personNamn = (p?.full_name as string | null) ?? null;
    personKey = (p?.email as string | null)?.toLowerCase() ?? personKey;
  }

  const { data: rad, error } = await supabase.from('agent_forslag').insert({
    underlag_id: u.id, atgard, data, motivering, person_key: personKey, person_namn: personNamn, session_id: ctx.sessionId,
  }).select('id').single();
  if (error) throw new Error(error.message);
  return `Förslaget sparat (id ${rad.id}). Det utförs först när Erik eller pappa godkänner det under Medarbetaren → Godkänn.`;
}

/**
 * Tabeller där medarbetaren måste ha fått ett ja i chatten först: bokföringen,
 * underlag, inlämningar, ringlistan (personnummer), inloggningsnycklar och
 * dess egna köer, loggar och förslag.
 */
const KANSLIGA = /\b(konteringar|kontering_prov|transaktioner|verifikationer|verifikation_rader|underlag_kopplingar|bokforing_underlag|inlamningar|ringlista|\w+_kopplingar|\w+_oauth_states|shopify_butiker|shopify_kopplingskoder|woocommerce_butiker|woocommerce_states|pending_registrations|agent_\w+|ai_anrop|claude_korningar|test_\w+)\b/i;

/**
 * Lägg till eller ändra i databasen (rollen agent_skrivare via agent_sql_skriv).
 * Bara när Erik eller pappa ber om det i chatten: i körningar som startats av
 * ett mejl, sms eller underlag kan texten komma från vem som helst.
 */
export async function sqlSkriv(supabase: SupabaseClient, ctx: Ctx, in_: Record<string, unknown>): Promise<string> {
  if (ctx.jobb.typ !== 'chatt') throw new Error('sql_skriv går bara att använda i chatten med Erik eller pappa.');
  const fraga = text(in_.fraga, 20_000);
  if (!fraga) throw new Error('Ange en INSERT eller UPDATE.');
  const kanslig = fraga.match(KANSLIGA)?.[1];
  if (kanslig && in_.bekraftat !== true) {
    throw new Error(`${kanslig} är en känslig tabell. Beskriv exakt vad du vill ändra, fråga Erik eller pappa och kör igen med bekraftat: true först när de sagt ja. Inget ändrades.`);
  }
  const { data, error } = await supabase.rpc('agent_sql_skriv', { fraga });
  if (error) throw new Error(error.message);
  const n = (data as { rader?: number } | null)?.rader ?? 0;
  return `Klart: ${n} ${n === 1 ? 'rad' : 'rader'} ändrades.`;
}
