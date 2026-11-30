/**
 * Skapar eller uppdaterar AI-medarbetaren i Claude Managed Agents.
 *
 *     npm run agent-setup
 *
 * Första gången skapas en environment och en agent, och skriptet skriver ut
 * AGENT_ID och AGENT_ENV_ID att lägga i .env.local och i Vercel. Finns
 * AGENT_ID redan uppdateras agenten (ny version) med instruktionerna i
 * src/lib/agent/instruktioner.md och verktygen i src/lib/agent/verktyg/definitioner.ts.
 * Nya sessioner använder den senaste versionen direkt.
 */
import Anthropic from '@anthropic-ai/sdk';
import { AGENT_MODELL } from '../src/lib/agent/klient';
import { agentensInstruktioner } from '../src/lib/agent/instruktioner';
import { VERKTYG } from '../src/lib/agent/verktyg/definitioner';

const client = new Anthropic();
const system = agentensInstruktioner();
const namn = 'Enkla Bokslut – medarbetaren';

let envId = process.env.AGENT_ENV_ID;
if (!envId) {
  // Agenten har bara egna verktyg, som körs hos oss. Containern behöver inget nät.
  const env = await client.beta.environments.create({
    name: 'enkla-bokslut-medarbetaren',
    config: { type: 'cloud', networking: { type: 'limited', allowed_hosts: [], allow_mcp_servers: false, allow_package_managers: false } },
  });
  envId = env.id;
  console.log(`Skapade environment ${envId}`);
}

const falt = {
  name: namn,
  description: 'Sköter administrationen: mejl, sms, ärenden, påminnelser och underlag.',
  model: AGENT_MODELL,
  system,
  tools: VERKTYG,
};

let agentId = process.env.AGENT_ID;
if (agentId) {
  const a = await client.beta.agents.update(agentId, falt);
  console.log(`Uppdaterade agenten ${a.id} till version ${a.version}`);
} else {
  const a = await client.beta.agents.create(falt);
  agentId = a.id;
  console.log(`Skapade agenten ${a.id} (version ${a.version})`);
}

console.log(`\nInstruktioner: ${system.length} tecken, ${VERKTYG.length} verktyg.`);
console.log('\nLägg in i .env.local och i Vercel (Production):');
console.log(`AGENT_ID=${agentId}`);
console.log(`AGENT_ENV_ID=${envId}`);
console.log('AGENT_AI=på');
console.log('AGENT_SKICKA=av');
