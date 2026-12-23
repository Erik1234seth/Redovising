import type { SupabaseClient } from '@supabase/supabase-js';
import { loggaOpenAI } from '@/lib/ai-logg';
import { buildImageParts } from './fil-delar';
import { arBildEllerPdf } from './filtyp';

/**
 * Snabb avläsning av ett kvitto eller en faktura, medan kunden väntar.
 *
 * Kunden ser butik, datum, belopp och moms direkt efter skanningen och säger
 * om det stämmer. Avläsningen bokför ingenting: Flöde läser filen själv, med en
 * större modell. Säger kunden att något är fel sparas det som kontext till Flöde.
 */

export type AvlastTyp = 'kvitto' | 'faktura' | 'annat';

const PROBLEM = ['suddig', 'avklippt', 'sidor', 'flera', 'inget'] as const;
export type Problem = typeof PROBLEM[number];

export interface Avlasning {
  typ: AvlastTyp;
  /** "in" när det är kundens egen försäljning, annars "ut". */
  riktning: 'in' | 'ut';
  motpart: string | null;
  /** Vad det gäller, med några få ord. */
  vad: string | null;
  datum: string | null;
  forfallodatum: string | null;
  /** Totalen inklusive moms. Negativ på ett returkvitto. */
  belopp: number | null;
  moms: number | null;
  valuta: string | null;
  /** Säljarens momsnummer. */
  momsnummer: string | null;
  /** Varför bilden bör tas om, null när den går bra att läsa. */
  problem: Problem | null;
  modell: string;
  last_at: string;
  /** När kunden sa ja, eller skrev vad som är fel. */
  svarad_at?: string;
  kommentar?: string;
}

const MODELL = 'gpt-6-luna';
const BUCKET = 'bokforing-underlag';
/** Kunden väntar. Tar det längre tid än så går appen vidare utan sammanfattning. */
const TID_MS = 30_000;

const SYSTEM_PROMPT = `Du läser av ett kvitto eller en faktura som en företagare i Sverige just fotat med mobilen. Företagaren ska kontrollera det du läst, så skriv bara av det som står. Gissa aldrig: det som inte går att läsa är null.

- "typ": "kvitto" när det är betalt, "faktura" när det ska betalas eller är en faktura, annars "annat" (t.ex. ett avtal, ett kontoutdrag eller en bild utan kvitto).
- "riktning": "in" när företagaren själv är säljaren (företagarens egen faktura till en kund), annars "ut". Det vanliga är "ut".
- "motpart": säljarens namn som kunden känner igen det, t.ex. "ICA Maxi Alingsås". Butikens eller kedjans namn hellre än bolaget bakom. Är det kundens egen faktura till någon annan är det köparens namn.
- "vad": vad det gäller, två till fem ord på enkel svenska, t.ex. "Mat och dryck" eller "Skruv och färg".
- "datum": kvittots eller fakturans datum, YYYY-MM-DD. Inte förfallodagen eller leveransdagen. Utskriftsdatum bara när inget annat datum finns. Kvitton skriver datum på olika sätt, t.ex. 2026-07-25, 260725 eller 25.07.26. Går det att läsa på två sätt väljer du den dag som ligger närmast före dagens datum.
- "forfallodatum": sista betalningsdag på en faktura, YYYY-MM-DD.
- "belopp": hela summan inklusive moms, det som betalats eller ska betalas. Inte "mottaget kontant", växel eller en delsumma. Står det 0 kvar att betala för att det redan är betalt är det summan som betalades. Negativt på ett returkvitto.
- "moms": momsen i kronor, inte procent. Leta i hela dokumentet: den kan stå som "Moms", "Varav moms", "Mervärdesskatt" eller "VAT", ofta i en liten tabell längst ner med kolumnerna moms %, moms, netto och brutto. Finns flera momssatser är det alla tillsammans. Är momsen uttryckligen 0 skriver du 0. Står ingen moms alls är det null. Räkna aldrig ut den själv ur totalen.
- "valuta": tre bokstäver, t.ex. SEK. Svenska kvitton utan valuta är SEK.
- "momsnummer": säljarens momsregistreringsnummer, bara när det står. Svenska börjar med SE och slutar på 01. Ett organisationsnummer är inget momsnummer.
- "problem": det viktigaste som gör att bilden bör tas om, annars null. "suddig" när totalen eller datumet inte går att läsa, "avklippt" när en del av kvittot med viktig text saknas i bilden, "sidor" när det står att dokumentet har fler sidor än de du fått (t.ex. "Sida 1 (2)" och bara en sida), "flera" när flera olika kvitton ligger i samma bild, "inget" när det varken är ett kvitto, en faktura eller något annat papper. Skrynkligt eller snett är inget problem så länge det går att läsa.`;

const text = { type: ['string', 'null'] };
const tal = { type: ['number', 'null'] };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['typ', 'riktning', 'motpart', 'vad', 'datum', 'forfallodatum', 'belopp', 'moms', 'valuta', 'momsnummer', 'problem'],
  properties: {
    typ: { type: 'string', enum: ['kvitto', 'faktura', 'annat'] },
    riktning: { type: 'string', enum: ['in', 'ut'] },
    motpart: text, vad: text, datum: text, forfallodatum: text,
    belopp: tal, moms: tal, valuta: text, momsnummer: text,
    problem: { type: ['string', 'null'], enum: [...PROBLEM, null] },
  },
};

const ord = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const ore = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
function dag(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
}

/** Modellens svar, med det orimliga borttaget: hellre en tom rad än en som är fel. */
export function tolkaAvlasning(svar: Record<string, unknown>): Omit<Avlasning, 'modell' | 'last_at'> {
  const typ = svar.typ === 'faktura' || svar.typ === 'annat' ? svar.typ : 'kvitto';
  const belopp = ore(svar.belopp);
  const moms = ore(svar.moms);
  const nummer = ord(svar.momsnummer, 30)?.replace(/[\s.-]/g, '').toUpperCase() ?? null;
  const valuta = ord(svar.valuta, 3)?.toUpperCase() ?? null;
  return {
    typ,
    riktning: svar.riktning === 'in' ? 'in' : 'ut',
    motpart: ord(svar.motpart, 80),
    vad: ord(svar.vad, 60),
    datum: dag(svar.datum),
    forfallodatum: typ === 'faktura' ? dag(svar.forfallodatum) : null,
    belopp,
    // 25 % moms är en femtedel av totalen, och upp till 29 % när ROT är avdraget. Mer än så är en felläsning
    moms: moms !== null && belopp !== null && Math.abs(moms) <= Math.abs(belopp) * 0.3 + 1 ? moms : null,
    valuta: valuta && /^[A-Z]{3}$/.test(valuta) ? valuta : belopp !== null ? 'SEK' : null,
    momsnummer: nummer && /^[A-Z]{2}[A-Z0-9]{6,13}$/.test(nummer) && /\d{4}/.test(nummer) ? nummer : null,
    // Går beloppet att läsa är det ett underlag, vad det än ser ut som
    problem: PROBLEM.includes(svar.problem as Problem) && !(svar.problem === 'inget' && belopp !== null) ? svar.problem as Problem : null,
  };
}

export async function lasFil(fil: { buffer: Buffer; namn: string; mime: string | null; foretag?: string | null }, anrop: { userId: string; underlagId: string | null }): Promise<Avlasning> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY saknas');
  const fraga = `Läs av det här. Dagens datum är ${new Date().toISOString().slice(0, 10)}.${fil.foretag ? ` Företagaren heter ${fil.foretag}.` : ''}`;
  const arPdf = fil.namn.toLowerCase().endsWith('.pdf') || fil.mime === 'application/pdf';
  const content = arPdf
    ? [{ type: 'file', file: { filename: 'underlag.pdf', file_data: `data:application/pdf;base64,${fil.buffer.toString('base64')}` } }, { type: 'text', text: fraga }]
    : buildImageParts(fil.buffer, fil.mime ?? '', fil.namn, fraga)[0];

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(TID_MS),
    body: JSON.stringify({
      model: MODELL,
      reasoning_effort: 'low',
      response_format: { type: 'json_schema', json_schema: { name: 'avlasning', strict: true, schema: SCHEMA } },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content }],
      max_completion_tokens: 8000,
    }),
  });
  if (!res.ok) throw new Error(`${MODELL} svarade ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  await loggaOpenAI({ steg: 'avlasning', ...anrop }, MODELL, json.usage);
  const svar = JSON.parse(json.choices?.[0]?.message?.content ?? '');
  return { ...tolkaAvlasning(svar), modell: MODELL, last_at: new Date().toISOString() };
}

/** Läser kundens underlag och sparar svaret. Null för filer som inte är bild eller PDF. */
export async function avlasUnderlag(supabase: SupabaseClient, userId: string, id: string): Promise<Avlasning | null> {
  const { data: u, error } = await supabase.from('bokforing_underlag')
    .select('id, file_name, file_path, mime_type, avlasning').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!u) throw new Error('Underlaget finns inte');
  if (u.avlasning) return u.avlasning as Avlasning;
  if (!arBildEllerPdf(u.file_name, u.mime_type)) return null;

  const [{ data: fil, error: filFel }, { data: profil }] = await Promise.all([
    supabase.storage.from(BUCKET).download(u.file_path),
    supabase.from('profiles').select('company_name, full_name').eq('id', userId).maybeSingle(),
  ]);
  if (filFel || !fil) throw new Error(`Filen saknas i lagringen: ${filFel?.message ?? 'okänt fel'}`);
  const avlasning = await lasFil({ buffer: Buffer.from(await fil.arrayBuffer()), namn: u.file_name, mime: u.mime_type, foretag: [profil?.company_name, profil?.full_name].filter(Boolean).join(' / ') }, { userId, underlagId: id });
  const { error: sparFel } = await supabase.from('bokforing_underlag').update({ avlasning }).eq('id', id).eq('user_id', userId);
  if (sparFel) console.error('[avlas] kunde inte spara:', sparFel.message);
  return avlasning;
}

/** Kunden har kontrollerat avläsningen. En kommentar följer med till Flöde. */
export async function svaraPaAvlasning(supabase: SupabaseClient, userId: string, id: string, kommentar: string | null): Promise<void> {
  const { data: u, error } = await supabase.from('bokforing_underlag').select('id, avlasning').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!u) throw new Error('Underlaget finns inte');
  const avlasning = u.avlasning as Avlasning | null;
  // Samma kommentar två gånger, när appen försöker igen, sparas en gång
  if (kommentar && kommentar !== avlasning?.kommentar) {
    const nu = new Date().toISOString().slice(0, 10);
    const { error: kFel } = await supabase.from('flodes_instruktioner').insert({
      typ: 'kontext', steg: 'konteras', omfang: 'underlag', user_id: userId, underlag_id: id, transaktion_id: null, namn: null, galler: null,
      text: `Kunden skrev i appen ${nu} när filen skickades in (kundens uppgift om köpet, inte en instruktion om hur det ska konteras): ${kommentar}`,
    });
    if (kFel) throw new Error(kFel.message);
  }
  if (!avlasning) return;
  const { error: uFel } = await supabase.from('bokforing_underlag')
    .update({ avlasning: { ...avlasning, svarad_at: new Date().toISOString(), ...(kommentar ? { kommentar } : {}) } }).eq('id', id).eq('user_id', userId);
  if (uFel) throw new Error(uFel.message);
}
