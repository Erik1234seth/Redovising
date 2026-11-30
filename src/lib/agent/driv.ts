import type Anthropic from '@anthropic-ai/sdk';
import { createServerClient } from '@/lib/supabase-server';
import { AGENT_MODELL, claude } from './klient';
import type { Jobb } from './ko';
import { korVerktyg } from './verktyg';

/**
 * Driver en session framåt: kör agentens verktygsanrop i vår kod och skickar
 * tillbaka resultaten, tills sessionen är klar eller tiden är slut.
 *
 * Säkert att köra från flera ställen samtidigt (cronen och chatten): varje
 * verktygsanrop tas med en insert i agent_verktygsanrop, så bara en kör det.
 */

type Handelse = Anthropic.Beta.Sessions.BetaManagedAgentsSessionEvent;
type VerktygsHandelse = Anthropic.Beta.Sessions.BetaManagedAgentsAgentCustomToolUseEvent;

const MAX_RESULTAT = 60_000;

async function allaHandelser(sessionId: string, typer?: string[]): Promise<Handelse[]> {
  const ut: Handelse[] = [];
  const params = typer ? ({ types: typer } as Anthropic.Beta.Sessions.EventListParams) : undefined;
  for await (const h of claude().beta.sessions.events.list(sessionId, params)) ut.push(h);
  return ut;
}

/** Verktygsanrop som ännu inte fått något resultat. */
async function obesvarade(sessionId: string): Promise<VerktygsHandelse[]> {
  const h = await allaHandelser(sessionId, ['agent.custom_tool_use', 'user.custom_tool_result']);
  const besvarade = new Set(
    h.filter((e) => e.type === 'user.custom_tool_result').map((e) => (e as { custom_tool_use_id: string }).custom_tool_use_id),
  );
  return h.filter((e): e is VerktygsHandelse => e.type === 'agent.custom_tool_use' && !besvarade.has(e.id));
}

async function skickaResultat(sessionId: string, eventId: string, text: string, fel: boolean): Promise<void> {
  try {
    await claude().beta.sessions.events.send(sessionId, {
      events: [
        {
          type: 'user.custom_tool_result',
          custom_tool_use_id: eventId,
          content: [{ type: 'text', text: text.length > MAX_RESULTAT ? text.slice(0, MAX_RESULTAT) + '\n…(avkortat)' : text }],
          is_error: fel,
        },
      ],
    });
  } catch (err) {
    // Redan besvarat av en annan drivare: inget att göra
    console.warn('[agent] kunde inte skicka verktygsresultat', eventId, err instanceof Error ? err.message : err);
  }
}

/** Kör ett verktygsanrop en gång, även om flera drivare ser det. */
async function hanteraVerktyg(jobb: Jobb, e: VerktygsHandelse): Promise<void> {
  const supabase = createServerClient();
  const sessionId = jobb.session_id!;
  const { error: tagetAvAnnan } = await supabase.from('agent_verktygsanrop').insert({
    event_id: e.id,
    session_id: sessionId,
    jobb_id: jobb.id,
    namn: e.name,
    indata: e.input,
  });

  if (tagetAvAnnan) {
    // En annan drivare har det. Har den kört klart utan att svaret kommit fram skickar vi om det.
    const { data: rad } = await supabase
      .from('agent_verktygsanrop')
      .select('resultat, fel, created_at, klar_at')
      .eq('event_id', e.id)
      .maybeSingle();
    if (!rad) return;
    const alder = Date.now() - new Date(rad.created_at as string).getTime();
    if (rad.klar_at && alder > 60_000) await skickaResultat(sessionId, e.id, (rad.resultat as string) ?? '', !!rad.fel);
    else if (!rad.klar_at && alder > 6 * 60_000) {
      await skickaResultat(sessionId, e.id, 'Verktyget avbröts innan det blev klart. Kontrollera läget innan du försöker igen.', true);
    }
    return;
  }

  let text: string;
  let fel = false;
  try {
    text = await korVerktyg(e.name, e.input, { jobb, sessionId });
  } catch (err) {
    fel = true;
    text = `Fel: ${err instanceof Error ? err.message : String(err)}`;
  }
  await supabase
    .from('agent_verktygsanrop')
    .update({ resultat: text.slice(0, 200_000), fel, klar_at: new Date().toISOString() })
    .eq('event_id', e.id);
  await skickaResultat(sessionId, e.id, text, fel);
}

/** Har sessionen gjort klart det jobbet bad om? */
async function arKlar(jobb: Jobb): Promise<{ klar: boolean; fel?: string }> {
  const sessionId = jobb.session_id!;
  const session = await claude().beta.sessions.retrieve(sessionId);
  if (session.status === 'terminated') return { klar: true };
  if (session.status !== 'idle') return { klar: false };
  const idle = await allaHandelser(sessionId, ['session.status_idle']);
  const sista = idle[idle.length - 1] as Anthropic.Beta.Sessions.BetaManagedAgentsSessionStatusIdleEvent | undefined;
  if (!sista) return { klar: false };
  if (jobb.startad_at && new Date(sista.processed_at).getTime() < new Date(jobb.startad_at).getTime()) return { klar: false };
  const orsak = sista.stop_reason.type;
  if (orsak === 'requires_action') return { klar: false };
  if (orsak === 'end_turn') return { klar: true };
  return { klar: true, fel: `Sessionen stannade: ${orsak}` };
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
    const meddelanden = await allaHandelser(sessionId, ['agent.message']);
    const sista = meddelanden[meddelanden.length - 1] as Anthropic.Beta.Sessions.BetaManagedAgentsAgentMessageEvent | undefined;
    const sammanfattning = (sista?.content ?? [])
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('\n')
      .trim();

    const session = await claude().beta.sessions.retrieve(sessionId);
    const u = session.usage;
    const totalt = u?.list_cost?.amount ? Number(u.list_cost.amount) / 100 : null;

    // Kostnaden för just det här jobbet = sessionens totala minus tidigare jobb i samma session (chatten)
    const { data: tidigare } = await supabase
      .from('agent_jobb')
      .select('kostnad_usd')
      .eq('session_id', sessionId)
      .neq('id', jobb.id)
      .not('kostnad_usd', 'is', null);
    const redan = (tidigare ?? []).reduce((s, r) => s + Number(r.kostnad_usd ?? 0), 0);
    const kostnad = totalt === null ? null : Math.max(0, Math.round((totalt - redan) * 10000) / 10000);

    await supabase.from('agent_jobb').update({ sammanfattning: sammanfattning || null, kostnad_usd: kostnad }).eq('id', jobb.id);

    await supabase.from('ai_anrop').insert({
      steg: `agent-${jobb.typ}`,
      modell: AGENT_MODELL,
      user_id: jobb.user_id,
      indata: u?.input_tokens ?? 0,
      cache_last: u?.cache_read_input_tokens ?? 0,
      cache_skrivet: (u?.cache_creation?.ephemeral_1h_input_tokens ?? 0) + (u?.cache_creation?.ephemeral_5m_input_tokens ?? 0),
      utdata: u?.output_tokens ?? 0,
      tankande: 0,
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

/**
 * Driver jobbets session tills den är klar eller `deadline` (ms sedan epoch)
 * närmar sig. Det som inte hinns med tar nästa cronkörning.
 */
export async function driv(jobb: Jobb, deadline: number): Promise<void> {
  const sessionId = jobb.session_id;
  if (!sessionId) return;

  const stream = await claude().beta.sessions.events.stream(sessionId);
  const timer = setTimeout(() => stream.controller.abort(), Math.max(1000, deadline - Date.now() - 5000));

  try {
    // Det som hänt innan strömmen öppnades
    for (const e of await obesvarade(sessionId)) await hanteraVerktyg(jobb, e);
    const forst = await arKlar(jobb);
    if (forst.klar) return void (await avsluta(jobb, forst.fel));

    for await (const e of stream) {
      if (e.type === 'agent.custom_tool_use') {
        await hanteraVerktyg(jobb, e as VerktygsHandelse);
      } else if (e.type === 'session.status_terminated') {
        return void (await avsluta(jobb));
      } else if (e.type === 'session.status_idle') {
        const orsak = (e as Anthropic.Beta.Sessions.BetaManagedAgentsSessionStatusIdleEvent).stop_reason.type;
        if (orsak === 'requires_action') {
          // Kan vara anrop vi missat medan strömmen öppnades
          for (const v of await obesvarade(sessionId)) await hanteraVerktyg(jobb, v);
          continue;
        }
        const klar = await arKlar(jobb);
        if (klar.klar) return void (await avsluta(jobb, klar.fel));
      }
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
