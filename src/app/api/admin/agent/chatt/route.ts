import { NextResponse, after } from 'next/server';
import type OpenAI from 'openai';
import { createServerClient } from '@/lib/supabase-server';
import { agentPa } from '@/lib/agent/brytare';
import { klient } from '@/lib/agent/klient';
import { drivNu, laggJobb, startaNu, type Bifogad } from '@/lib/agent/ko';
import { lankaUnderlag } from '@/lib/agent/kundfiler';
import { arModell, arTankande, jobbetsVal, type Modell } from '@/lib/agent/modeller';

/**
 * Chatten med AI-medarbetaren i /admin/medarbetare.
 *
 * Varje chatt är en session i OpenAIs Agents API (agent_chattar håller
 * listan). Ett meddelande blir ett chattjobb i kön som startas direkt, och
 * resten körs efter svaret med after(). Sidan frågar varannan sekund tills
 * jobbet är klart. Meddelandena läses ur sessionens items, så inget sparas
 * dubbelt. Chattar från tiden med Claude (sesn_…) går inte att öppna och
 * visas inte.
 */
export const maxDuration = 300;

type Item = OpenAI.Beta.Agents.AgentSessionItem;

export interface ChattRad {
  id: string;
  vem: 'vi' | 'medarbetaren' | 'verktyg';
  text: string;
  tid: string | null;
  /** Filer vi bifogat (namn och file_id ur markeringen, se bifogadMarkering i @/lib/agent/ko). */
  filer?: SkickadFil[];
  /** Verktyg: vad det fick (t.ex. SQL-frågan) och vad det svarade, avkortat. */
  indata?: unknown;
  resultat?: string;
  fel?: boolean;
  /** Mejl- eller sms-utkast som verktyget skrev, som det ser ut nu (det kan ha ändrats eller skickats). */
  utkast?: Utkast;
  /** Sista svaret på ett av våra meddelanden: vad jobbet kostade och vilken modell som körde. */
  kostnad?: { usd: number; modell: Modell };
}

/** underlag_id finns när filen valdes från en kund. */
interface SkickadFil { namn: string; file_id: string; underlag_id?: string }
interface Anrop { indata: unknown; resultat: string | null; fel: boolean }
export interface Utkast {
  typ: 'mejl' | 'sms'; id: string; till: string; amne: string | null; text: string;
  /** draft, sending, sent, discarded (mejl), failed/skipped (sms) */
  status: string; fel: string | null; svar: boolean;
}

/** Utkastets id i svaret från skriv_mejl och skriv_sms ("Utkast sparat (id …)"). */
const UTKAST_ID = /utkast sparat \(id ([0-9a-f-]{36})\)/i;
interface ChattJobb { status: string; fel: string | null; refs: { modell?: string; tankande?: string }[] | null; kostnad_usd: number | null; created_at: string }

/** Så mycket av verktygets svar som visas i chatten. */
const MAX_RESULTAT = 4000;

type Innehall = { type: string; text?: string }[] | undefined;

/** Tiden som chattjobben sätter först i meddelandet visas inte. */
const CHATT_TID = /^\[[^\]\n]*\]\n/;

/** Markeringen före en bifogad fil (bifogadMarkering i @/lib/agent/ko). */
const BIFOGAD = /^\[Bifogad fil: (.*) \(([0-9a-f-]{36})\)(?: underlag:([0-9a-f-]{36}))?\]$/;

/** Filens text, som bara agenten ska se (filinnehallMarkering i @/lib/agent/ko). */
const FILINNEHALL = /^\[Filinnehåll: /;

/** Vårt meddelande: texten för sig och de bifogade filerna för sig. */
function vartMeddelande(content: unknown): { text: string; filer: SkickadFil[] } {
  const filer: SkickadFil[] = [];
  const delar: string[] = [];
  for (const b of (content as Innehall) ?? []) {
    if (b.type !== 'input_text' || !b.text || FILINNEHALL.test(b.text)) continue;
    const m = b.text.match(BIFOGAD);
    if (m) filer.push({ namn: m[1], file_id: m[2], ...(m[3] ? { underlag_id: m[3] } : {}) });
    else delar.push(b.text);
  }
  const t = delar.join('\n').trim().replace(CHATT_TID, '').trim();
  return { text: t === '(tomt meddelande)' ? '' : t, filer };
}

const isoTid = (s: number | null | undefined) => (s ? new Date(s * 1000).toISOString() : null);

/**
 * Items har inga tider, men turerna har: vårt meddelande får turens start och
 * agentens svar turens slut. Det räcker för "Arbetade i X s" på sidan.
 */
function rader(
  items: Item[],
  turer: Map<string, OpenAI.Beta.Agents.Sessions.Turn>,
  anrop: Map<string, Anrop>,
  jobb: ChattJobb[],
  utkast: Map<string, Utkast>,
): ChattRad[] {
  const ut: ChattRad[] = [];
  // Sista svaret efter varje meddelande från oss, och jobbet som meddelandet startade
  let svar: ChattRad | null = null;
  let jobbet: ChattJobb | undefined;
  const satt = () => {
    if (svar && jobbet?.kostnad_usd != null) svar.kostnad = { usd: Number(jobbet.kostnad_usd), modell: jobbetsVal(jobbet).modell };
  };
  for (const it of items) {
    const tur = 'turn_id' in it ? turer.get(it.turn_id) : undefined;
    if (it.type === 'message' && it.role === 'user') {
      satt();
      svar = null;
      // Jobbet som startade det här meddelandet: det senaste som lades före turen (med lite marginal)
      const t0 = (tur?.created_at ?? 0) * 1000 + 10_000;
      jobbet = [...jobb].reverse().find((j) => new Date(j.created_at).getTime() <= t0);
      const { text: t, filer } = vartMeddelande(it.content);
      ut.push({ id: it.id ?? `u-${it.turn_id}`, vem: 'vi', text: t, tid: isoTid(tur?.created_at), ...(filer.length ? { filer } : {}) });
    } else if (it.type === 'message' && it.role === 'assistant' && it.phase !== 'commentary') {
      const t = (it.content as Innehall ?? []).map((c) => (c.type === 'output_text' ? c.text ?? '' : '')).join('\n').trim();
      const rad: ChattRad = { id: it.id ?? `a-${it.turn_id}`, vem: 'medarbetaren', text: t, tid: isoTid(tur?.completed_at) };
      ut.push(rad);
      if (t) svar = rad;
    } else if (it.type === 'function_call') {
      const a = anrop.get(it.call_id);
      const resultat = a?.resultat ?? null;
      const u = utkast.get(utkastId(it.name, resultat) ?? '');
      ut.push({
        id: it.id, vem: 'verktyg', text: it.name, tid: null,
        indata: a?.indata ?? argument(it.arguments),
        ...(resultat ? { resultat: resultat.length > MAX_RESULTAT ? `${resultat.slice(0, MAX_RESULTAT)}\n…` : resultat } : {}),
        ...(a?.fel ? { fel: true } : {}),
        ...(u ? { utkast: u } : {}),
      });
    } else if (it.type === 'web_search_call') {
      // Webbsökningen körs hos OpenAI; vi ser bara vad den sökte på eller öppnade
      const act = it.action;
      const indata = act?.type === 'search' ? { fraga: act.query ?? act.queries?.join(' · ') ?? '' }
        : act?.type === 'open_page' ? { sida: act.url ?? '' }
        : act?.type === 'find_in_page' ? { sokte_pa_sidan: act.pattern ?? '' }
        : {};
      ut.push({ id: it.id, vem: 'verktyg', text: act?.type === 'open_page' ? 'webbsida' : 'webbsok', tid: null, indata });
    }
  }
  satt();
  return ut.filter((r) => r.text || r.filer?.length);
}

const utkastId = (namn: string, resultat: string | null) =>
  (namn === 'skriv_mejl' || namn === 'skriv_sms') && resultat ? resultat.match(UTKAST_ID)?.[1] ?? null : null;

/** Utkasten som chattens skriv_mejl och skriv_sms skapade, som de ser ut i dag. */
async function hamtaUtkast(supabase: ReturnType<typeof createServerClient>, loggade: { namn: string; resultat: string | null }[]) {
  const ids = (typ: string) => loggade.filter((a) => a.namn === typ).map((a) => utkastId(a.namn, a.resultat)).filter((x): x is string => !!x);
  const [mejl, sms] = [ids('skriv_mejl'), ids('skriv_sms')];
  const [{ data: m }, { data: s }] = await Promise.all([
    mejl.length ? supabase.from('mejl_utkast').select('id, till_email, amne, text, status, fel, svar_pa_message_id').in('id', mejl) : Promise.resolve({ data: [] }),
    sms.length ? supabase.from('sms_messages').select('id, phone, body, status, error').in('id', sms) : Promise.resolve({ data: [] }),
  ]);
  const ut = new Map<string, Utkast>();
  for (const r of (m ?? []) as { id: string; till_email: string; amne: string | null; text: string; status: string; fel: string | null; svar_pa_message_id: string | null }[]) {
    ut.set(r.id, { typ: 'mejl', id: r.id, till: r.till_email, amne: r.amne, text: r.text, status: r.status, fel: r.fel, svar: !!r.svar_pa_message_id });
  }
  for (const r of (s ?? []) as { id: string; phone: string; body: string; status: string; error: string | null }[]) {
    ut.set(r.id, { typ: 'sms', id: r.id, till: r.phone, amne: null, text: r.body, status: r.status, fel: r.error, svar: false });
  }
  return ut;
}

function argument(a: unknown): unknown {
  if (typeof a !== 'string') return a;
  try { return JSON.parse(a); } catch { return a; }
}

export async function GET(request: Request) {
  const supabase = createServerClient();
  const sessionId = new URL(request.url).searchParams.get('session');

  if (!sessionId) {
    const { data, error } = await supabase.from('agent_chattar').select('id, session_id, titel, created_at, senast_at')
      .not('session_id', 'like', 'sesn_%')
      .order('senast_at', { ascending: false }).limit(50);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ chattar: data ?? [], pa: agentPa() });
  }

  try {
    const items: Item[] = [];
    const turer = new Map<string, OpenAI.Beta.Agents.Sessions.Turn>();
    await Promise.all([
      (async () => { for await (const it of klient().beta.agents.sessions.items.list(sessionId, { order: 'asc' })) items.push(it); })(),
      (async () => { for await (const t of klient().beta.agents.sessions.turns.list(sessionId)) turer.set(t.id, t); })(),
    ]);
    const [{ data: allaJobb }, { data: loggade }] = await Promise.all([
      supabase.from('agent_jobb').select('status, fel, refs, kostnad_usd, created_at').eq('session_id', sessionId)
        .order('created_at', { ascending: true }).limit(500),
      supabase.from('agent_verktygsanrop').select('event_id, namn, indata, resultat, fel').eq('session_id', sessionId).limit(2000),
    ]);
    const jobbLista = (allaJobb ?? []) as ChattJobb[];
    const jobb = jobbLista[jobbLista.length - 1];
    const anrop = new Map<string, Anrop>((loggade ?? []).map((a) => [a.event_id, { indata: a.indata, resultat: a.resultat, fel: a.fel }]));
    const alla = rader(items, turer, anrop, jobbLista, await hamtaUtkast(supabase, loggade ?? []));
    const svar = alla.filter((r) => r.vem === 'medarbetaren');
    (await lankaUnderlag(supabase, svar.map((r) => r.text))).forEach((t, i) => { svar[i].text = t; });
    return NextResponse.json({
      rader: alla,
      arbetar: jobb?.status === 'kor' || jobb?.status === 'vantar',
      fel: jobb?.status === 'fel' ? jobb.fel : null,
      // Det som valdes senast i chatten, så att väljaren visar det när chatten öppnas
      ...(jobb ? jobbetsVal(jobb) : {}),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!agentPa()) return NextResponse.json({ error: 'Medarbetaren är avstängd (AGENT_AI och OPENAI_AGENT_ID).' }, { status: 409 });
  const supabase = createServerClient();
  const body = await request.json().catch(() => ({}));
  const meddelande = typeof body.text === 'string' ? body.text.trim().slice(0, 20_000) : '';
  const sessionId = typeof body.session === 'string' && body.session ? body.session : null;
  // Filerna har redan laddats upp via /api/admin/agent/fil; här kommer bara deras id
  const skickade: unknown[] = Array.isArray(body.filer) ? body.filer : [];
  // Sidan stoppar fler än tio, men skulle fler ändå komma hit säger vi ifrån i stället för att tappa några
  if (skickade.length > 10) return NextResponse.json({ error: `Högst 10 filer per meddelande (du skickade ${skickade.length}).` }, { status: 400 });
  const filer: Bifogad[] = skickade
    .filter((f): f is Bifogad => typeof (f as Partial<Bifogad>)?.file_id === 'string' && /^[0-9a-f-]{36}$/.test((f as Bifogad).file_id) && typeof (f as Bifogad).namn === 'string')
    .map((f: Bifogad) => ({
      file_id: f.file_id, namn: f.namn.replace(/[\[\]\n]/g, ' ').slice(0, 150), typ: f.typ === 'bild' ? 'bild' : 'dokument',
      ...(typeof f.underlag_id === 'string' && /^[0-9a-f-]{36}$/.test(f.underlag_id) ? { underlag_id: f.underlag_id } : {}),
    }));
  // Modell och tänkande ur väljaren i chatten; utan val körs standard (Terra)
  const val = {
    ...(arModell(body.modell) ? { modell: body.modell } : {}),
    ...(arTankande(body.tankande) ? { tankande: body.tankande } : {}),
  };
  if (!meddelande && !filer.length) return NextResponse.json({ error: 'Skriv något först' }, { status: 400 });

  if (sessionId) {
    const { data: pagar } = await supabase.from('agent_jobb').select('id').eq('session_id', sessionId)
      .in('status', ['vantar', 'kor']).limit(1).maybeSingle();
    if (pagar) return NextResponse.json({ error: 'Medarbetaren svarar fortfarande på förra meddelandet.' }, { status: 409 });
  }

  const jobbId = await laggJobb({ typ: 'chatt', sessionId, ref: { typ: 'text', text: meddelande, ...(filer.length ? { filer } : {}), ...val } });
  if (!jobbId) return NextResponse.json({ error: 'Kunde inte lägga meddelandet i kön' }, { status: 500 });

  try {
    const jobb = await startaNu(jobbId);
    if (!jobb?.session_id) return NextResponse.json({ error: 'Jobbet startades redan av någon annan' }, { status: 409 });
    const nu = new Date().toISOString();
    if (sessionId) {
      await supabase.from('agent_chattar').update({ senast_at: nu }).eq('session_id', sessionId);
    } else {
      await supabase.from('agent_chattar').insert({ session_id: jobb.session_id, titel: (meddelande.split('\n')[0] || filer.map((f) => f.namn).join(', ')).slice(0, 80), senast_at: nu });
    }
    after(() => drivNu(jobb, Date.now() + 280_000));
    return NextResponse.json({ session: jobb.session_id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
