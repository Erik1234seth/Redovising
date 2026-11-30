import type OpenAI from 'openai';
import { createServerClient } from '@/lib/supabase-server';
import { klient } from './klient';
import { MODELLER, jobbetsVal } from './modeller';
import type { Jobb } from './ko';
import { korVerktyg } from './verktyg';

/**
 * Driver en session framåt: kör agentens verktygsanrop i vår kod och skickar
 * tillbaka resultaten, tills sessionen är klar eller tiden är slut.
 *
 * Säkert att köra från flera ställen samtidigt (cronen och chatten): varje
 * verktygsanrop tas med en insert i agent_verktygsanrop, så bara en kör det.
 */

type Session = OpenAI.Beta.Agents.AgentSession;
type Anrop = OpenAI.Beta.Agents.AgentSession.SessionRequiredActionResourceFunctionCall;
type Tur = OpenAI.Beta.Agents.Sessions.Turn;

const MAX_RESULTAT = 60_000;

/** Turerna (ett meddelande och det agenten gjorde av det) sedan jobbet startade. */
async function jobbetsTurer(jobb: Jobb): Promise<Tur[]> {
  // Några sekunders marginal: sessionen kan ha skapats strax innan startad_at sattes
  const fran = jobb.startad_at ? new Date(jobb.startad_at).getTime() / 1000 - 5 : 0;
  const ut: Tur[] = [];
  for await (const t of klient().beta.agents.sessions.turns.list(jobb.session_id!, { order: 'desc' })) {
    if (t.created_at < fran) break;
    if (!t.subagent_id) ut.push(t);
  }
  return ut.reverse();
}

function argument(a: unknown): unknown {
  if (typeof a !== 'string') return a;
  try {
    return JSON.parse(a);
  } catch {
    return {};
  }
}

async function skickaResultat(sessionId: string, a: Anrop, text: string, fel: boolean, bilder: string[] = []): Promise<void> {
  const kort = text.length > MAX_RESULTAT ? text.slice(0, MAX_RESULTAT) + '\n…(avkortat)' : text;
  // Med bilder (t.ex. ett öppnat underlag) blir svaret texten följd av bilderna
  const output = bilder.length
    ? [{ type: 'input_text' as const, text: kort }, ...bilder.map((b) => ({ type: 'input_image' as const, image_url: b }))]
    : kort;
  try {
    await klient().beta.agents.sessions.events.create(sessionId, {
      events: [{
        type: 'agent.session.input.tool_result',
        call_id: a.call_id,
        turn_id: a.turn_id,
        success: !fel,
        ...(fel ? { error: kort } : { output }),
      }],
    });
  } catch (err) {
    // Redan besvarat av en annan drivare: inget att göra
    console.warn('[agent] kunde inte skicka verktygsresultat', a.call_id, err instanceof Error ? err.message : err);
  }
}

/** Kör ett verktygsanrop en gång, även om flera drivare ser det. */
async function hanteraVerktyg(jobb: Jobb, a: Anrop): Promise<void> {
  const supabase = createServerClient();
  const sessionId = jobb.session_id!;
  const indata = argument(a.arguments);
  const { error: tagetAvAnnan } = await supabase.from('agent_verktygsanrop').insert({
    event_id: a.call_id,
    session_id: sessionId,
    jobb_id: jobb.id,
    namn: a.name,
    indata,
  });

  if (tagetAvAnnan) {
    // En annan drivare har det. Har den kört klart utan att svaret kommit fram skickar vi om det.
    const { data: rad } = await supabase
      .from('agent_verktygsanrop')
      .select('resultat, fel, created_at, klar_at')
      .eq('event_id', a.call_id)
      .maybeSingle();
    if (!rad) return;
    const alder = Date.now() - new Date(rad.created_at as string).getTime();
    if (rad.klar_at && alder > 60_000) await skickaResultat(sessionId, a, (rad.resultat as string) ?? '', !!rad.fel);
    else if (!rad.klar_at && alder > 6 * 60_000) {
      await skickaResultat(sessionId, a, 'Verktyget avbröts innan det blev klart. Kontrollera läget innan du försöker igen.', true);
    }
    return;
  }

  let text: string;
  let bilder: string[] = [];
  let fel = false;
  try {
    const svar = await korVerktyg(a.name, indata, { jobb, sessionId });
    if (typeof svar === 'string') text = svar;
    else {
      bilder = svar.bilder;
      // Loggen får texten och hur många bilder som skickades, inte bilderna själva
      text = bilder.length ? `${svar.text}\n\n(${bilder.length} ${bilder.length === 1 ? 'bild' : 'bilder'} skickades med)` : svar.text;
    }
  } catch (err) {
    fel = true;
    text = `Fel: ${err instanceof Error ? err.message : String(err)}`;
  }
  await supabase
    .from('agent_verktygsanrop')
    .update({ resultat: text.slice(0, 200_000), fel, klar_at: new Date().toISOString() })
    .eq('event_id', a.call_id);
  await skickaResultat(sessionId, a, text, fel, bilder);
}

const funktionsanrop = (s: Session): Anrop[] =>
  s.required_actions.filter((r): r is Anrop => r.type === 'function_call');

/** Har sessionen gjort klart det jobbet bad om? */
async function arKlar(jobb: Jobb, s: Session): Promise<{ klar: boolean; fel?: string }> {
  if (s.status === 'failed') return { klar: true, fel: `Sessionen misslyckades: ${s.error ?? 'okänt fel'}` };
  if (s.status === 'budget_reached') return { klar: true, fel: 'Sessionen nådde sin kostnadsgräns' };
  if (s.status !== 'idle') return { klar: false };
  const turer = await jobbetsTurer(jobb);
  if (!turer.length) {
    // Meddelandet har inte blivit en tur än. Har det gått länge har något gått fel.
    const alder = jobb.startad_at ? Date.now() - new Date(jobb.startad_at).getTime() : 0;
    return alder > 3 * 60_000 ? { klar: true, fel: 'Meddelandet kom aldrig fram till agenten' } : { klar: false };
  }
  if (turer.some((t) => t.status === 'queued' || t.status === 'in_progress' || t.status === 'waiting')) return { klar: false };
  const sista = turer[turer.length - 1];
  if (sista.status === 'failed') return { klar: true, fel: `Agenten stannade: ${sista.error?.message ?? 'okänt fel'}` };
  if (sista.status === 'cancelled') return { klar: true, fel: 'Körningen avbröts' };
  return { klar: true };
}

/** Agentens sista svar i sessionen (det som visas som sammanfattning). */
async function sistaSvaret(sessionId: string): Promise<string> {
  for await (const item of klient().beta.agents.sessions.items.list(sessionId, { order: 'desc' })) {
    if (item.type === 'message' && item.role === 'assistant' && item.phase !== 'commentary') {
      return item.content.map((c) => ('text' in c && c.type === 'output_text' ? c.text : '')).join('\n').trim();
    }
  }
  return '';
}

/** Markerar jobbet klart och sparar sammanfattning och kostnad. Körs bara en gång per jobb. */
export async function avsluta(jobb: Jobb, fel?: string): Promise<void> {
  const supabase = createServerClient();
  const sessionId = jobb.session_id!;
  const { data: tagen } = await supabase
    .from('agent_jobb')
    .update({ status: fel ? 'fel' : 'klar', fel: fel ?? null, klar_at: new Date().toISOString() })
    .eq('id', jobb.id)
    .eq('status', 'kor')
    .select('id')
    .maybeSingle();
  if (!tagen) return;

  try {
    const sammanfattning = await sistaSvaret(sessionId);

    // Kostnaden för just det här jobbet: turerna sedan jobbet startade. Turen
    // kan vara klar en stund innan dess usage finns (då blev kostnaden 0), så
    // vi väntar några sekunder på den.
    let turer = await jobbetsTurer(jobb);
    for (let forsok = 0; forsok < 5 && (!turer.length || turer.some((t) => !t.usage)); forsok++) {
      await new Promise((r) => setTimeout(r, 1500));
      turer = await jobbetsTurer(jobb);
    }
    const u = { indata: 0, cache: 0, utdata: 0, tankande: 0 };
    for (const t of turer) {
      if (!t.usage) continue;
      const cache = t.usage.input_tokens_details?.cached_tokens ?? 0;
      u.cache += cache;
      u.indata += Math.max(0, t.usage.input_tokens - cache);
      u.utdata += t.usage.output_tokens;
      u.tankande += t.usage.output_tokens_details?.reasoning_tokens ?? 0;
    }
    const { modell } = jobbetsVal(jobb);
    const PRIS = MODELLER[modell].pris;
    const kostnad = Math.round(((u.indata * PRIS.indata + u.cache * PRIS.cache + u.utdata * PRIS.utdata) / 1e6) * 10000) / 10000;

    await supabase.from('agent_jobb').update({ sammanfattning: sammanfattning || null, kostnad_usd: kostnad }).eq('id', jobb.id);

    await supabase.from('ai_anrop').insert({
      steg: `agent-${jobb.typ}`,
      modell,
      user_id: jobb.user_id,
      indata: u.indata,
      cache_last: u.cache,
      cache_skrivet: 0,
      utdata: u.utdata,
      tankande: u.tankande,
      webbsokningar: 0,
      kodmiljoer: 0,
      kostnad_usd: kostnad,
    });

    if (jobb.typ !== 'chatt' && jobb.typ !== 'manuell') {
      await supabase.from('claude_korningar').insert({
        typ: `agent-${jobb.typ}`,
        meddelanden_till: new Date().toISOString(),
        sammanfattning: sammanfattning || null,
      });
    }
  } catch (err) {
    console.error('[agent] kunde inte spara avslut', jobb.id, err);
  }
}

/** Händelser som betyder att sessionen kan ha ändrat läge och ska kollas igen. */
const VAKNA = new Set([
  'agent.session.requires_action',
  'agent.session.idle',
  'agent.session.failed',
  'agent.session.budget_reached',
  'agent.session.turn.completed',
  'agent.session.turn.failed',
  'agent.session.turn.cancelled',
]);

/**
 * Driver jobbets session tills den är klar eller `deadline` (ms sedan epoch)
 * närmar sig. Det som inte hinns med tar nästa körning av kön.
 */
export async function driv(jobb: Jobb, deadline: number): Promise<void> {
  const sessionId = jobb.session_id;
  if (!sessionId) return;

  const stream = await klient().beta.agents.sessions.events.stream(sessionId, { include_obfuscation: false }, undefined);
  const timer = setTimeout(() => stream.controller.abort(), Math.max(1000, deadline - Date.now() - 5000));

  /** Kollar läget: kör väntande verktyg, avslutar om klart. Svarar true när jobbet är klart. */
  const kolla = async (): Promise<boolean> => {
    const s = await klient().beta.agents.sessions.retrieve(sessionId);
    const anrop = funktionsanrop(s);
    if (anrop.length) {
      await Promise.all(anrop.map((a) => hanteraVerktyg(jobb, a)));
      return false;
    }
    const k = await arKlar(jobb, s);
    if (k.klar) await avsluta(jobb, k.fel);
    return k.klar;
  };

  try {
    // Det som hänt innan strömmen öppnades
    if (await kolla()) return;
    for await (const e of stream) {
      if (VAKNA.has(e.type) && (await kolla())) return;
      if (Date.now() > deadline - 5000) break;
    }
  } catch (err) {
    if (!(err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message)))) throw err;
  } finally {
    clearTimeout(timer);
    try {
      stream.controller.abort();
    } catch {
      /* redan stängd */
    }
  }
}
