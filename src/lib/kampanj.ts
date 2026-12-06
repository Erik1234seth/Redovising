import { Resend } from 'resend';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SIGNATURE_HTML } from '@/lib/emails/signature';

/**
 * Mejlutskicket till potentiella kunder (2026-12-06).
 *
 * Ett mejl per mottagare, ett i taget. Apps Script (apps-script/kampanj.gs)
 * anropar /api/kampanj/skicka-nasta varje minut, och servern avgör utifrån
 * inställningarna om det är dags: intervallet, tidsfönstret och vardagar.
 *
 * Mejlen går via Resend från underdomänen seth.enklabokslut.se, så att
 * skräppostanmälningar inte drar ner huvuddomänen eller Eriks Gmail. Svaren
 * går till erik+kampanj@enklabokslut.se: de landar i Eriks Gmail, synkas in
 * av sync-mail.gs och visas i Inkorgens mapp Kampanj.
 *
 * Resend meddelar leverans, studs, anmälan, öppning och klick via
 * /api/kampanj/resend. Utskicket pausar sig självt om för många studsar
 * eller anmäls som skräppost (se pausaVidBehov).
 */

export const KAMPANJ_FRAN = process.env.KAMPANJ_FRAN || 'Erik på Enkla Bokslut <erik@seth.enklabokslut.se>';
export const KAMPANJ_SVAR_TILL = (process.env.KAMPANJ_SVAR_TILL || 'erik+kampanj@enklabokslut.se').toLowerCase();
// www, inte enklabokslut.se: den skickar vidare med en omdirigering, och Gmails
// avregistrering med ett klick (POST) följer inte alltid sådana
const BAS_URL = (process.env.KAMPANJ_BAS_URL || 'https://www.enklabokslut.se').replace(/\/$/, '');

export interface KampanjInstallningar {
  aktiv: boolean;
  intervall_minuter: number;
  start_tid: string;
  slut_tid: string;
  bara_vardagar: boolean;
  amne: string;
  text: string;
  paus_orsak: string | null;
  senast_skickad_at: string | null;
}

export interface KampanjMottagare {
  id: string;
  email: string;
  namn: string | null;
  token: string;
}

export async function lasInstallningar(supabase: SupabaseClient): Promise<KampanjInstallningar> {
  const { data, error } = await supabase.from('kampanj_installningar')
    .select('aktiv, intervall_minuter, start_tid, slut_tid, bara_vardagar, amne, text, paus_orsak, senast_skickad_at')
    .eq('id', 1).single();
  if (error) throw new Error(`Kunde inte läsa kampanjinställningarna: ${error.message}`);
  return data as KampanjInstallningar;
}

/** "08:00:00" → minuter efter midnatt. */
const minuter = (tid: string) => {
  const [h, m] = tid.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Klockan och veckodagen i Sverige, oavsett var servern står. */
function svenskTid(nu: Date) {
  const delar = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(nu).map((p) => [p.type, p.value]));
  return { minut: Number(delar.hour) * 60 + Number(delar.minute), helg: delar.weekday === 'lör' || delar.weekday === 'sön' };
}

/** Null om utskicket får skicka nu, annars varför inte. */
export function varforInte(inst: KampanjInstallningar, nu = new Date()): string | null {
  if (!inst.aktiv) return inst.paus_orsak ? `pausat: ${inst.paus_orsak}` : 'pausat';
  if (!inst.amne.trim() || !inst.text.trim()) return 'ämne eller text saknas';
  const { minut, helg } = svenskTid(nu);
  if (inst.bara_vardagar && helg) return 'helg';
  if (minut < minuter(inst.start_tid) || minut >= minuter(inst.slut_tid)) return 'utanför tidsfönstret';
  return null;
}

/** Ordet med stor första bokstav, men bara om hela namnet stod i versaler eller gemener. */
function snyggt(namn: string): string {
  if (namn !== namn.toUpperCase() && namn !== namn.toLowerCase()) return namn;
  return namn.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, fore, b) => fore + b.toUpperCase());
}

/**
 * Förnamnet ur listans namn. Enskilda firmor står som "Efternamn, Förnamn
 * Mellannamn". Utan kommatecken är det troligen ett firmanamn, och då blir
 * hälsningen bara "Hej".
 */
export function fornamn(namn: string | null): string {
  const efter = (namn ?? '').split(',')[1]?.trim();
  if (!efter) return '';
  return snyggt(efter.split(/\s+/)[0] ?? '');
}

/** {fornamn} byts mot förnamnet. Saknas det försvinner det, med mellanslaget före: "Hej {fornamn}," → "Hej,". */
export function personlig(mall: string, m: Pick<KampanjMottagare, 'namn'>): string {
  const f = fornamn(m.namn);
  return mall.replace(/ ?\{fornamn\}/g, f ? ` ${f}` : '').replace(/^\{fornamn\}/gm, f);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Länkar i texten blir klickbara. */
const lankar = (s: string) => s.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}" style="color:#1b4f8a;">${u}</a>`);

export const avregistreringslank = (token: string) => `${BAS_URL}/api/kampanj/avregistrera?t=${token}`;

export function byggMejl(inst: Pick<KampanjInstallningar, 'amne' | 'text'>, m: Pick<KampanjMottagare, 'namn' | 'token'>) {
  const text = personlig(inst.text, m).trim();
  const avreg = avregistreringslank(m.token);
  const stycken = text.split(/\n\s*\n/).map((s) => `<p style="margin:0 0 14px 0;">${lankar(esc(s.trim())).replace(/\n/g, '<br>')}</p>`);
  const html =
    '<div style="font-family:-apple-system, BlinkMacSystemFont, \'Segoe UI\', Arial, sans-serif; font-size:14px; line-height:1.6; color:#0a233d;">' +
      stycken.join('') + SIGNATURE_HTML +
      `<p style="margin:28px 0 0 0; font-size:11px; color:#9ca3af;">Vill du inte få mejl från oss? <a href="${avreg}" style="color:#9ca3af;">Avregistrera dig här</a>.</p>` +
    '</div>';
  const textversion = `${text}\n\nMed vänliga hälsningar,\nErik Seth\nEnkla Bokslut\n072-519 16 16\nwww.enklabokslut.se\n\n`
    + `Vill du inte få mejl från oss? Avregistrera dig här: ${avreg}`;
  return { subject: personlig(inst.amne, m).trim(), html, text: textversion };
}

let resend: Resend | null = null;
const getResend = () => (resend ??= new Resend(process.env.RESEND_API_KEY));

/**
 * Ett fel från Resend. `adressfel` är sant när det är mottagarens adress som
 * inte duger; då hoppas just den över. Annat (domänen inte verifierad, fel
 * nyckel, kvoten slut) gäller alla mejl, och då pausas utskicket.
 */
export class KampanjFel extends Error {
  constructor(message: string, public adressfel: boolean) { super(message); }
}

/** Skickar mejlet till mottagaren, eller till `till` för ett testmejl. Ger Resends id. */
export async function skickaKampanjmejl(
  inst: Pick<KampanjInstallningar, 'amne' | 'text'>,
  m: KampanjMottagare,
  till?: string,
): Promise<string> {
  const { subject, html, text } = byggMejl(inst, m);
  const avreg = avregistreringslank(m.token);
  const { data, error } = await getResend().emails.send({
    from: KAMPANJ_FRAN,
    to: till ?? m.email,
    replyTo: KAMPANJ_SVAR_TILL,
    subject,
    html,
    text,
    headers: {
      // Avregistrering med ett klick i Gmail och Outlook. Krävs av Gmail och Yahoo vid utskick.
      'List-Unsubscribe': `<${avreg}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    tags: [{ name: 'kampanj', value: till ? 'test' : 'utskick' }],
  }, till ? undefined : { idempotencyKey: `kampanj-${m.id}` });
  if (error || !data) {
    const msg = error?.message ?? 'Resend svarade inte';
    // "Invalid `to` field …" är adressen. "The … domain is not verified" gäller alla mejl.
    const adressfel = error?.name === 'validation_error' && /`to`|recipient|email address/i.test(msg) && !/not verified|verify your domain/i.test(msg);
    throw new KampanjFel(msg, adressfel);
  }
  return data.id;
}

/** Över de här andelarna pausar utskicket sig självt. Gmail kräver under 0,3 % skräppostanmälningar. */
const MAX_ANMALDA = 0.003;
const MAX_STUDSADE = 0.05;

/**
 * Pausar utskicket om för många anmält det som skräppost eller studsat.
 * Väntar tills några har gått ut, så att en enda studs bland de första inte
 * stoppar allt.
 */
export async function pausaVidBehov(supabase: SupabaseClient): Promise<void> {
  const rakna = async (statusar: string[]) => {
    const { count } = await supabase.from('kampanj_mottagare').select('id', { count: 'exact', head: true }).in('status', statusar);
    return count ?? 0;
  };
  const [skickade, anmalda, studsade] = await Promise.all([
    rakna(['skickad', 'studsad', 'anmald', 'avregistrerad']), rakna(['anmald']), rakna(['studsad']),
  ]);
  let orsak: string | null = null;
  if (anmalda >= 2 && anmalda / skickade > MAX_ANMALDA) orsak = `${anmalda} av ${skickade} har anmält mejlet som skräppost`;
  else if (studsade >= 10 && studsade / skickade > MAX_STUDSADE) orsak = `${studsade} av ${skickade} mejl har studsat`;
  if (!orsak) return;
  await supabase.from('kampanj_installningar')
    .update({ aktiv: false, paus_orsak: orsak, updated_at: new Date().toISOString() })
    .eq('id', 1).eq('aktiv', true);
}

/** "Kuckovic, Nedzad" → "Nedzad Kuckovic", som man skriver ett namn i ett mejl. */
export function namnForst(namn: string | null): string | null {
  if (!namn) return null;
  const [efter, fore] = namn.split(',').map((s) => s.trim());
  return snyggt(fore ? `${fore} ${efter}` : namn);
}

const somMonster = (email: string) => email.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * När ett svar på utskicket kommit in (från import-routen): mottagaren
 * markeras som svarad, och blir lead om personen inte redan finns som lead
 * eller kund. Leadet läggs in direkt i contact_requests med ref 'kampanj',
 * inte via handleNewLead — den skickar välkomstmejl och SMS, och det blir
 * konstigt till någon som just skrivit till oss.
 */
export async function noteraKampanjsvar(supabase: SupabaseClient, svar: { customer_email: string | null; sent_at: string }[]) {
  const forst = new Map<string, string>();
  for (const s of svar) {
    const e = s.customer_email?.trim().toLowerCase();
    if (e && (!forst.has(e) || s.sent_at < forst.get(e)!)) forst.set(e, s.sent_at);
  }
  for (const [email, nar] of forst) {
    const { data: m } = await supabase.from('kampanj_mottagare')
      .select('id, namn, telefon, svarat_at').eq('email', email).maybeSingle();
    if (!m) continue;
    if (!m.svarat_at) await supabase.from('kampanj_mottagare').update({ svarat_at: nar }).eq('id', m.id);

    const [lead, konto] = await Promise.all([
      supabase.from('contact_requests').select('id', { count: 'exact', head: true }).ilike('email', somMonster(email)),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).ilike('email', somMonster(email)),
    ]);
    if ((lead.count ?? 0) > 0 || (konto.count ?? 0) > 0) continue;
    const { error } = await supabase.from('contact_requests').insert({
      email, name: namnForst(m.namn), phone: m.telefon || null,
      package_type: 'komplett', ref: 'kampanj', notes: 'Svarade på mejlutskicket',
    });
    if (error) console.error('[kampanj] kunde inte lägga in leadet', email, error.message);
  }
}

/**
 * Till AI:n som svarar okända avsändare: mejlet personen fick från oss, som
 * en del av historiken. Utskicket gick via Resend och finns därför inte i
 * mejlarkivet. Tom sträng om personen inte fått något utskick.
 *
 * Texten byggs ur inställningarna som de ser ut nu. Ändras texten mitt i
 * utskicket ser AI:n den nya, inte den personen fick.
 */
export async function kampanjHistorik(supabase: SupabaseClient, email: string): Promise<string> {
  const { data: m } = await supabase.from('kampanj_mottagare')
    .select('id, email, namn, token, skickad_at').eq('email', email.trim().toLowerCase()).not('skickad_at', 'is', null).maybeSingle();
  if (!m) return '';
  const inst = await lasInstallningar(supabase).catch(() => null);
  if (!inst) return '';
  const { subject, text } = byggMejl(inst, m);
  return `From: erik@enklabokslut.se (vårt mejlutskick till potentiella kunder)\nDate: ${m.skickad_at}\nSubject: ${subject}\n\n${text}`;
}
