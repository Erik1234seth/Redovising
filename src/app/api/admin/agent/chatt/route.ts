import { NextResponse, after } from 'next/server';
import type Anthropic from '@anthropic-ai/sdk';
import { createServerClient } from '@/lib/supabase-server';
import { agentPa } from '@/lib/agent/brytare';
import { claude } from '@/lib/agent/klient';
import { drivNu, laggJobb, startaNu, type Bifogad } from '@/lib/agent/ko';

/**
 * Chatten med AI-medarbetaren i /admin/medarbetare.
 *
 * Varje chatt är en session hos Anthropic (agent_chattar håller listan).
 * Ett meddelande blir ett chattjobb i kön som startas direkt, och resten körs
 * efter svaret med after(). Sidan frågar varannan sekund tills jobbet är klart.
 * Meddelandena läses ur sessionens händelser, så inget sparas dubbelt.
 */
export const maxDuration = 300;

type Handelse = Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;

export interface ChattRad {
  id: string;
  vem: 'vi' | 'medarbetaren' | 'verktyg';
  text: string;
  tid: string | null;
  /** Filer vi bifogat (namn och file_id ur markeringen, se bifogadMarkering i @/lib/agent/ko). */
  filer?: { namn: string; file_id: string }[];
}

type Innehall = { type: string; text?: string }[] | undefined;

const text = (content: unknown) => ((content as Innehall) ?? [])
  .map((b) => (b.type === 'text' ? b.text ?? '' : '')).join('\n').trim();

/** Tiden som chattjobben sätter först i meddelandet visas inte. */
const CHATT_TID = /^\[[^\]\n]*\]\n/;

/** Markeringen före en bifogad fil. */
const BIFOGAD = /^\[Bifogad fil: (.*) \((file_[^)]+)\)\]$/;

/** Vårt meddelande: texten för sig och de bifogade filerna för sig. */
function vartMeddelande(content: unknown): { text: string; filer: { namn: string; file_id: string }[] } {
  const filer: { namn: string; file_id: string }[] = [];
  const delar: string[] = [];
  for (const b of (content as Innehall) ?? []) {
    if (b.type !== 'text' || !b.text) continue;
    const m = b.text.match(BIFOGAD);
    if (m) filer.push({ namn: m[1], file_id: m[2] });
    else delar.push(b.text);
  }
  const t = delar.join('\n').trim().replace(CHATT_TID, '').trim();
  return { text: t === '(tomt meddelande)' ? '' : t, filer };
}

function rader(handelser: Handelse[]): ChattRad[] {
  const ut: ChattRad[] = [];
  for (const h of handelser) {
    const tid = (h as { processed_at?: string | null }).processed_at ?? null;
    if (h.type === 'user.message') {
      const { text: t, filer } = vartMeddelande(h.content);
      ut.push({ id: h.id, vem: 'vi', text: t, tid, ...(filer.length ? { filer } : {}) });
    } else if (h.type === 'agent.message') ut.push({ id: h.id, vem: 'medarbetaren', text: text(h.content), tid });
    else if (h.type === 'agent.custom_tool_use') ut.push({ id: h.id, vem: 'verktyg', text: h.name, tid });
  }
  return ut.filter((r) => r.text || r.filer?.length);
}

export async function GET(request: Request) {
  const supabase = createServerClient();
  const sessionId = new URL(request.url).searchParams.get('session');

  if (!sessionId) {
    const { data, error } = await supabase.from('agent_chattar').select('id, session_id, titel, created_at, senast_at')
      .order('senast_at', { ascending: false }).limit(50);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ chattar: data ?? [], pa: agentPa() });
  }

  try {
    const handelser: Handelse[] = [];
    for await (const h of claude().beta.sessions.events.list(sessionId, {
      types: ['user.message', 'agent.message', 'agent.custom_tool_use'],
    } as Anthropic.Beta.Sessions.EventListParams)) handelser.push(h);
    const { data: jobb } = await supabase.from('agent_jobb').select('status, fel').eq('session_id', sessionId)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    return NextResponse.json({
      rader: rader(handelser),
      arbetar: jobb?.status === 'kor' || jobb?.status === 'vantar',
      fel: jobb?.status === 'fel' ? jobb.fel : null,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!agentPa()) return NextResponse.json({ error: 'Medarbetaren är avstängd (AGENT_AI, AGENT_ID och AGENT_ENV_ID).' }, { status: 409 });
  const supabase = createServerClient();
  const body = await request.json().catch(() => ({}));
  const meddelande = typeof body.text === 'string' ? body.text.trim().slice(0, 20_000) : '';
  const sessionId = typeof body.session === 'string' && body.session ? body.session : null;
  // Filerna har redan laddats upp via /api/admin/agent/fil; här kommer bara deras id
  const filer: Bifogad[] = (Array.isArray(body.filer) ? body.filer : [])
    .filter((f: Partial<Bifogad>) => typeof f?.file_id === 'string' && /^file_[\w-]+$/.test(f.file_id) && typeof f.namn === 'string')
    .slice(0, 10)
    .map((f: Bifogad) => ({ file_id: f.file_id, namn: f.namn.replace(/[\[\]\n]/g, ' ').slice(0, 150), typ: f.typ === 'bild' ? 'bild' : 'dokument' }));
  if (!meddelande && !filer.length) return NextResponse.json({ error: 'Skriv något först' }, { status: 400 });

  if (sessionId) {
    const { data: pagar } = await supabase.from('agent_jobb').select('id').eq('session_id', sessionId)
      .in('status', ['vantar', 'kor']).limit(1).maybeSingle();
    if (pagar) return NextResponse.json({ error: 'Medarbetaren svarar fortfarande på förra meddelandet.' }, { status: 409 });
  }

  const jobbId = await laggJobb({ typ: 'chatt', sessionId, ref: { typ: 'text', text: meddelande, ...(filer.length ? { filer } : {}) } });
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
