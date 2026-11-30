import OpenAI from 'openai';

/**
 * AI-medarbetaren körs som en agent i OpenAIs Agents API. Agenten skapas av
 * scripts/agent-setup.mts, som skriver ut OPENAI_AGENT_ID. Agenten har bara
 * egna verktyg (./verktyg) och ingen miljö: allt den läser och gör körs i vår
 * kod. Varje jobb är en session hos OpenAI, som håller samtalet.
 */

export const AGENT_MODELL = 'gpt-6.1-terra';

/** Pris per miljon tokens för AGENT_MODELL (developers.openai.com/api/docs/pricing, 2026-11-30). */
export const PRIS = {
  /** Det som inte kom från cachen. Räknas som cacheskrivning (30 min), det dyraste det kan vara. */
  indata: 1.25,
  cache: 0.05,
  utdata: 5,
};

let openai: OpenAI | null = null;

export function klient(): OpenAI {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY saknas');
  openai ??= new OpenAI({ maxRetries: 4 });
  return openai;
}

export function agentId(): string {
  const id = process.env.OPENAI_AGENT_ID;
  if (!id) throw new Error('OPENAI_AGENT_ID saknas (kör npm run agent-setup)');
  return id;
}
