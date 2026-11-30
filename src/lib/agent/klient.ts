import OpenAI from 'openai';
import { STANDARD_MODELL } from './modeller';

/**
 * AI-medarbetaren körs som en agent i OpenAIs Agents API. Agenten skapas av
 * scripts/agent-setup.mts, som skriver ut OPENAI_AGENT_ID. Agenten har bara
 * egna verktyg (./verktyg) och ingen miljö: allt den läser och gör körs i vår
 * kod. Varje jobb är en session hos OpenAI, som håller samtalet.
 */

/** Agentens sparade modell. Chatten kan byta per session (./modeller). */
export const AGENT_MODELL = STANDARD_MODELL;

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
