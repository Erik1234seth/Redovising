/**
 * Skapar eller uppdaterar AI-medarbetaren i OpenAIs Agents API.
 *
 *     npm run agent-setup
 *
 * Första gången skapas agenten, och skriptet skriver ut OPENAI_AGENT_ID att
 * lägga i .env.local och i Vercel. Finns OPENAI_AGENT_ID redan uppdateras
 * agenten med instruktionerna i src/lib/agent/instruktioner.md och verktygen i
 * src/lib/agent/verktyg/definitioner.ts. Nya sessioner får ändringen direkt;
 * sessioner som redan finns behåller det de startade med.
 */
import OpenAI from 'openai';
import { AGENT_MODELL } from '../src/lib/agent/klient';
import { agentensInstruktioner } from '../src/lib/agent/instruktioner';
import { VERKTYG, WEBBSOKNING } from '../src/lib/agent/verktyg/definitioner';

const client = new OpenAI();
const instructions = await agentensInstruktioner();

const falt = {
  name: 'Enkla Bokslut – medarbetaren',
  model: AGENT_MODELL,
  instructions,
  reasoning: { effort: 'medium' as const },
  tools: [...VERKTYG, WEBBSOKNING],
  metadata: { app: 'enkla-bokslut' },
};

let agentId = process.env.OPENAI_AGENT_ID;
if (agentId) {
  const a = await client.beta.agents.update(agentId, falt);
  console.log(`Uppdaterade agenten ${a.id} (${a.model})`);
} else {
  const a = await client.beta.agents.create(falt);
  agentId = a.id;
  console.log(`Skapade agenten ${a.id} (${a.model})`);
}

console.log(`\nInstruktioner: ${instructions.length} tecken, ${VERKTYG.length} verktyg plus webbsökning.`);
console.log('\nLägg in i .env.local och i Vercel (Production):');
console.log(`OPENAI_AGENT_ID=${agentId}`);
console.log('AGENT_AI=på');
console.log('AGENT_SKICKA=av');
