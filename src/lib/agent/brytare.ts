/**
 * Brytare för AI-medarbetaren (OpenAIs Agents API, se ./klient).
 *
 * `AGENT_AI=på`  — medarbetaren tar över mejl- och sms-svaren, ärendena och
 *                  markeringen av nytt från kunden (kund_svar_at). Den gamla
 *                  mejl-AI:n, sms-AI:n och underlagsflödets svar körs inte.
 *                  Utan variabeln är allt som förut. Kräver OPENAI_AGENT_ID.
 * `AGENT_SKICKA=på` — medarbetaren skickar mejl och sms själv. Annars blir allt
 *                  utkast som godkänns i inkorgen (testperioden).
 */
const pa = (v: string | undefined) => ['på', 'pa', 'on', 'ja', '1', 'true'].includes(v?.trim().toLowerCase() ?? '');

export function agentPa(): boolean {
  return pa(process.env.AGENT_AI) && !!process.env.OPENAI_AGENT_ID;
}

export function agentSkickar(): boolean {
  return pa(process.env.AGENT_SKICKA);
}
