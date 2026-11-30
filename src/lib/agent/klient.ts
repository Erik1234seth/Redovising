import Anthropic from '@anthropic-ai/sdk';

/**
 * AI-medarbetaren körs som en agent i Claude Managed Agents. Agenten och dess
 * environment skapas av scripts/agent-setup.mjs, som skriver ut AGENT_ID och
 * AGENT_ENV_ID. Agenten har bara egna verktyg (./verktyg): allt den läser och
 * gör körs i vår kod, inget i Anthropics container.
 */

export const AGENT_MODELL = 'claude-opus-5-5';

let anthropic: Anthropic | null = null;

export function claude(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY saknas');
  anthropic ??= new Anthropic({ maxRetries: 4 });
  return anthropic;
}

export function agentId(): string {
  const id = process.env.AGENT_ID;
  if (!id) throw new Error('AGENT_ID saknas (kör scripts/agent-setup.mjs)');
  return id;
}

export function agentEnvId(): string {
  const id = process.env.AGENT_ENV_ID;
  if (!id) throw new Error('AGENT_ENV_ID saknas (kör scripts/agent-setup.mjs)');
  return id;
}

/** Länk till sessionen i Anthropic Console, för att följa vad agenten gjorde. */
export function sessionLank(sessionId: string): string {
  const ws = process.env.AGENT_WORKSPACE || 'default';
  return `https://platform.claude.com/workspaces/${ws}/sessions/${sessionId}`;
}
