import { send } from '@vercel/queue';

/**
 * Väcker AI-medarbetarens kö via Vercel Queues (ämnet agent, kopplat i
 * vercel.json till /api/queues/agent). Hobby-planen tillåter bara crons en
 * gång om dygnet, så kön driver sig själv: ett nytt jobb väcker den om en
 * minut, och en körning som inte hann bli klar väcker den igen direkt.
 *
 * Samma tiosekundersfönster ger samma idempotensnyckel, så tio händelser på
 * en gång blir ett uppvaknande. Går kön inte att nå (lokalt) gör det inget:
 * dagens cron och knappen Kör nu i /admin/medarbetare tar det som ligger.
 */
export const AGENT_AMNE = 'agent';

export async function vackKon(omSekunder: number): Promise<void> {
  const nar = Math.ceil((Date.now() / 1000 + omSekunder) / 10);
  try {
    await send(AGENT_AMNE, { nar }, { delaySeconds: Math.max(0, Math.round(omSekunder)), idempotencyKey: `agent-${nar}` });
  } catch (err) {
    console.warn('[agent] kön gick inte att väcka:', err instanceof Error ? err.message : err);
  }
}
