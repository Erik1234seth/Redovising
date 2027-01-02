import { createServerClient } from '@/lib/supabase-server';
import { agentPa } from './brytare';
import type OpenAI from 'openai';
import { agentensInstruktioner } from './instruktioner';
import { agentId, klient } from './klient';
import { jobbetsVal, type Modell, type Tankande } from './modeller';
import { driv } from './driv';
import { vackKon } from './vacka';
import { STARTA_FLODE, VERKTYG, WEBBSOKNING } from './verktyg/definitioner';

/**
 * Kön för AI-medarbetaren (tabellen agent_jobb).
 *
 * Mejl, sms och underlag lägger jobb via laggJobb(). Jobb för samma person som
 * kommer inom en minut slås ihop (ett mejl med bilagor blir ett jobb). Kön
 * väcks via Vercel Queues (./vacka, /api/queues/agent) och kör korKo(): den
 * fortsätter sessioner som inte hann bli klara och startar väntande jobb,
 * högst en session per person åt gången.
 */

export type JobbTyp = 'mejl' | 'sms' | 'underlag' | 'morgon' | 'chatt' | 'manuell';

export interface JobbRef {
  typ: 'mejl' | 'sms' | 'underlag' | 'text';
  id?: string;
  text?: string;
  fran?: string;
  /** Filer som bifogats i chatten (sparade i agent_bilagor, se /api/admin/agent/fil). */
  filer?: Bifogad[];
  /** Modell och tänkande som valts i chatten (./modeller). */
  modell?: Modell;
  tankande?: Tankande;
}

/** En bifogad fil. file_id är raden i agent_bilagor, underlag_id finns när filen valdes från en kund. */
export interface Bifogad { file_id: string; namn: string; typ: 'bild' | 'dokument'; underlag_id?: string }

/** Hur en bifogad fil märks i meddelandet. Chatten läser tillbaka namnet och id:t (BIFOGAD i chattens route). */
export const bifogadMarkering = (f: Bifogad) => `[Bifogad fil: ${f.namn} (${f.file_id})${f.underlag_id ? ` underlag:${f.underlag_id}` : ''}]`;

/** Före filens text i meddelandet. Chatten visar den inte (FILINNEHALL i chattens route). */
export const filinnehallMarkering = (namn: string) => `[Filinnehåll: ${namn}]`;

export interface Jobb {
  id: string;
  typ: JobbTyp;
  person_key: string | null;
  user_id: string | null;
  refs: JobbRef[];
  status: 'vantar' | 'kor' | 'klar' | 'fel';
  session_id: string | null;
  created_at: string;
  startad_at: string | null;
}

const VANTA_MS = 60_000; // samla ihop det som kommer nästan samtidigt
const MAX_SAMTIDIGA = 3;
const MAX_KORTID_MS = 30 * 60_000;

/** Lägger ett jobb, eller lägger till händelsen i ett väntande jobb för samma person. */
export async function laggJobb(jobb: {
  typ: JobbTyp;
  personKey?: string | null;
  userId?: string | null;
  ref?: JobbRef;
  sessionId?: string | null;
}): Promise<string | null> {
  if (!agentPa()) return null;
  const supabase = createServerClient();
  const personKey = jobb.personKey?.trim().toLowerCase() || null;

  if (personKey && ['mejl', 'sms', 'underlag'].includes(jobb.typ)) {
    const { data: vantande } = await supabase
      .from('agent_jobb')
      .select('id, refs, user_id')
      .eq('person_key', personKey)
      .eq('status', 'vantar')
      .in('typ', ['mejl', 'sms', 'underlag'])
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (vantande) {
      const refs = (vantande.refs as JobbRef[]) ?? [];
      if (jobb.ref && !refs.some((r) => r.typ === jobb.ref!.typ && r.id && r.id === jobb.ref!.id)) refs.push(jobb.ref);
      await supabase
        .from('agent_jobb')
        .update({ refs, user_id: vantande.user_id ?? jobb.userId ?? null })
        .eq('id', vantande.id)
        .eq('status', 'vantar');
      return vantande.id as string;
    }
  }

  const { data, error } = await supabase
    .from('agent_jobb')
    .insert({
      typ: jobb.typ,
      person_key: personKey,
      user_id: jobb.userId ?? null,
      refs: jobb.ref ? [jobb.ref] : [],
      session_id: jobb.sessionId ?? null,
    })
    .select('id')
    .single();
  if (error) {
    console.error('[agent] kunde inte lägga jobb:', error.message);
    return null;
  }
  // Chatten körs direkt av sin route; allt annat väntar en minut på att samlas ihop
  if (jobb.typ !== 'chatt' && jobb.typ !== 'manuell') await vackKon(VANTA_MS / 1000 + 5);
  return data.id as string;
}

function nuStockholm(): string {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'full', timeStyle: 'short' });
}

/** Det första meddelandet i sessionen: vad som har hänt och vad uppdraget är. */
export function uppdrag(jobb: Jobb): string {
  const nar = `Nu är det ${nuStockholm()}.`;
  const refs = jobb.refs ?? [];

  if (jobb.typ === 'chatt' || jobb.typ === 'manuell') {
    // Tiden står först inom hakparentes; chatten i adminpanelen visar den inte (CHATT_TID)
    return `[${nuStockholm()}]\n${refs.map((r) => r.text ?? '').join('\n\n').trim() || '(tomt meddelande)'}`;
  }

  if (jobb.typ === 'morgon') {
    return [
      nar,
      'Uppdrag: MORGONRUNDA.',
      'Gör morgonrundan enligt instruktionerna: kundöversikten, saknade underlag och uppgifter, deadlines, ärenden som förfaller och påminnelser. Gör bara det som behövs.',
      'Avsluta med morgonsammanfattningen till Erik och pappa som ditt sista meddelande.',
    ].join('\n');
  }

  const rader = refs.map((r) => {
    const extra = r.text ? ` (${r.text})` : '';
    if (r.typ === 'mejl') return `- Nytt mejl, gmail_message_id ${r.id}${r.fran ? ` från ${r.fran}` : ''}${extra}`;
    if (r.typ === 'sms') return `- Nytt sms, id ${r.id}${r.fran ? ` från ${r.fran}` : ''}${extra}`;
    if (r.typ === 'underlag') return `- Nytt underlag, id ${r.id}${extra}`;
    return `- ${r.text ?? ''}`;
  });
  return [
    nar,
    `Uppdrag: HÄNDELSE för person ${jobb.person_key ?? 'okänd'}${jobb.user_id ? ` (user_id ${jobb.user_id})` : ''}.`,
    'Det här har hänt:',
    ...rader,
    'Läs kundens öppna ärenden och det som hänt, och gör det som behövs: svara, uppdatera ärenden, markera ny info i Flöde, föreslå ändringar av underlag. Gör inget i onödan.',
    'Avsluta med en kort sammanfattning (en eller några rader) av vad du gjorde.',
  ].join('\n');
}

type Block = OpenAI.Beta.Agents.InputContentParam;

/**
 * Meddelandet till sessionen: uppdraget och, i chatten, de bifogade filerna
 * med var sin markering före. Agents API tar bara text och bilder, så en fil
 * kommer som sin text (PDF, Excel, CSV) och sina bilder (bilder, PDF-sidor).
 */
async function innehall(jobb: Jobb): Promise<Block[]> {
  const ut: Block[] = [{ type: 'input_text', text: uppdrag(jobb) }];
  const filer = (jobb.refs ?? []).flatMap((r) => r.filer ?? []);
  if (!filer.length) return ut;
  const { data } = await createServerClient().from('agent_bilagor').select('id, text, bilder')
    .in('id', filer.map((f) => f.file_id));
  const rader = new Map((data ?? []).map((r) => [r.id as string, r as { text: string | null; bilder: string[] | null }]));
  for (const f of filer) {
    ut.push({ type: 'input_text', text: bifogadMarkering(f) });
    const rad = rader.get(f.file_id);
    if (!rad) {
      ut.push({ type: 'input_text', text: `${filinnehallMarkering(f.namn)}\n(Filen finns inte längre.)` });
      continue;
    }
    if (rad.text) ut.push({ type: 'input_text', text: `${filinnehallMarkering(f.namn)}\n${rad.text}` });
    for (const bild of rad.bilder ?? []) ut.push({ type: 'input_image', image_url: bild });
  }
  return ut;
}

/** Startar sessionen för ett jobb som just tagits från kön. */
async function startaJobb(jobb: Jobb): Promise<string> {
  const supabase = createServerClient();
  const content = await innehall(jobb);
  let sessionId = jobb.session_id;
  const chatt = jobb.typ === 'chatt' || jobb.typ === 'manuell';
  const { modell, tankande } = jobbetsVal(jobb);
  // Verktygen följer alltid koden som kör, även i sessioner som startade före
  // en ändring. Annars kan agenten be om ett verktyg som den här versionen inte
  // har (eller tvärtom) tills agent-setup körts.
  const tools = [...VERKTYG, WEBBSOKNING];
  if (jobb.typ === 'chatt') tools.push(STARTA_FLODE);
  const agent = chatt ? { model: modell, reasoning: { effort: tankande }, tools } : { tools };

  if (sessionId) {
    // Session som fortsätter (chatt, eller ett jobb som slagits ihop), med det som är valt nu
    await klient().beta.agents.sessions.update(sessionId, { agent });
    await klient().beta.agents.sessions.events.create(sessionId, {
      events: [{ type: 'agent.session.input.message', input: [{ role: 'user', content }] }],
      'Idempotency-Key': `jobb-${jobb.id}`,
    });
  } else {
    const session = await klient().beta.agents.sessions.create({
      agent_id: agentId(),
      // Prompten som den är nu, så att en ändring i inkorgen gäller från nästa körning
      agent: { ...agent, instructions: await agentensInstruktioner() },
      environment: { type: 'none' },
      metadata: { jobb_id: jobb.id, typ: jobb.typ },
      input: [{ role: 'user', content }],
    });
    sessionId = session.id;
  }
  await supabase.from('agent_jobb').update({ session_id: sessionId }).eq('id', jobb.id);
  return sessionId;
}

/**
 * Kör kön en gång: fortsätter jobb som kör och startar väntande. Håller på
 * till `deadline` (ms sedan epoch), så att en Vercel-funktion hinner avsluta.
 */
export async function korKo(deadline: number): Promise<{ startade: number; drivna: number; kvar: number }> {
  if (!agentPa()) return { startade: 0, drivna: 0, kvar: 0 };
  const supabase = createServerClient();

  // Jobb som fastnat innan sessionen skapades
  await supabase
    .from('agent_jobb')
    .update({ status: 'fel', fel: 'Sessionen startade aldrig', klar_at: new Date().toISOString() })
    .eq('status', 'kor')
    .is('session_id', null)
    .lt('startad_at', new Date(Date.now() - 10 * 60_000).toISOString());

  // En körning som inte blivit klar på en halvtimme har hängt sig: avbryt den
  // i stället för att kön ska hålla på med den i det oändliga
  const { data: hangda } = await supabase
    .from('agent_jobb')
    .select('id, session_id')
    .eq('status', 'kor')
    .not('session_id', 'is', null)
    .lt('startad_at', new Date(Date.now() - MAX_KORTID_MS).toISOString());
  for (const h of hangda ?? []) {
    await klient().beta.agents.sessions.events.create(h.session_id as string, { events: [{ type: 'agent.session.input.cancel' }] }).catch(() => {});
    await supabase.from('agent_jobb').update({ status: 'fel', fel: 'Körningen tog för lång tid och avbröts', klar_at: new Date().toISOString() })
      .eq('id', h.id).eq('status', 'kor');
  }

  const { data: korande } = await supabase.from('agent_jobb').select('*').eq('status', 'kor').not('session_id', 'is', null);
  const pagaende = (korande ?? []) as Jobb[];
  const upptagna = new Set(pagaende.map((j) => j.person_key).filter(Boolean));

  const { data: vantande } = await supabase
    .from('agent_jobb')
    .select('*')
    .eq('status', 'vantar')
    .order('created_at', { ascending: true })
    .limit(20);

  const nya: Jobb[] = [];
  let lediga = Math.max(0, MAX_SAMTIDIGA - pagaende.filter((j) => j.typ !== 'chatt').length);
  for (const j of (vantande ?? []) as Jobb[]) {
    const chatt = j.typ === 'chatt' || j.typ === 'manuell';
    if (!chatt && Date.now() - new Date(j.created_at).getTime() < VANTA_MS) continue;
    if (!chatt && lediga <= 0) continue;
    if (j.person_key && upptagna.has(j.person_key)) continue;
    const { data: tagen } = await supabase
      .from('agent_jobb')
      .update({ status: 'kor', startad_at: new Date().toISOString() })
      .eq('id', j.id)
      .eq('status', 'vantar')
      .select('*')
      .maybeSingle();
    if (!tagen) continue;
    if (j.person_key) upptagna.add(j.person_key);
    if (!chatt) lediga--;
    nya.push(tagen as Jobb);
  }

  const startade: Jobb[] = [];
  for (const j of nya) {
    try {
      j.session_id = await startaJobb(j);
      startade.push(j);
    } catch (err) {
      const fel = err instanceof Error ? err.message : String(err);
      console.error('[agent] kunde inte starta jobb', j.id, fel);
      await supabase.from('agent_jobb').update({ status: 'fel', fel, klar_at: new Date().toISOString() }).eq('id', j.id);
    }
  }

  const attDriva = [...pagaende, ...startade];
  await Promise.all(attDriva.map((j) => driv(j, deadline).catch((err) => console.error('[agent] driv', j.id, err))));
  return { startade: startade.length, drivna: attDriva.length, kvar: await vackOmDetFinnsKvar() };
}

/**
 * Väcker kön igen om något är kvar: körningar som inte hann bli klara direkt,
 * väntande jobb när de har samlats ihop. Svarar med hur många som är kvar.
 */
export async function vackOmDetFinnsKvar(): Promise<number> {
  const supabase = createServerClient();
  const [{ count: kor }, { data: vantar }] = await Promise.all([
    supabase.from('agent_jobb').select('id', { count: 'exact', head: true }).eq('status', 'kor'),
    supabase.from('agent_jobb').select('created_at').eq('status', 'vantar').order('created_at').limit(1),
  ]);
  if (kor) {
    await vackKon(2);
  } else if (vantar?.length) {
    const kvarMs = VANTA_MS - (Date.now() - new Date(vantar[0].created_at as string).getTime());
    await vackKon(Math.max(2, kvarMs / 1000 + 2));
  }
  const { count: antalVantar } = await supabase.from('agent_jobb').select('id', { count: 'exact', head: true }).eq('status', 'vantar');
  return (kor ?? 0) + (antalVantar ?? 0);
}

/**
 * Startar ett väntande jobb direkt (chatten), utan att vänta på kön. Svarar
 * med jobbet och dess session, eller kastar om sessionen inte gick att skapa.
 */
export async function startaNu(jobbId: string): Promise<Jobb | null> {
  const supabase = createServerClient();
  const { data: tagen } = await supabase
    .from('agent_jobb')
    .update({ status: 'kor', startad_at: new Date().toISOString() })
    .eq('id', jobbId)
    .eq('status', 'vantar')
    .select('*')
    .maybeSingle();
  if (!tagen) return null;
  const jobb = tagen as Jobb;
  try {
    jobb.session_id = await startaJobb(jobb);
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err);
    await supabase.from('agent_jobb').update({ status: 'fel', fel, klar_at: new Date().toISOString() }).eq('id', jobb.id);
    throw new Error(fel);
  }
  return jobb;
}

/** Driver ett startat jobb tills `deadline`. Hinner det inte bli klart tar kön över. */
export async function drivNu(jobb: Jobb, deadline: number): Promise<void> {
  try {
    await driv(jobb, deadline);
  } finally {
    await vackOmDetFinnsKvar();
  }
}
