import fs from 'fs';
import path from 'path';
import { SERVICE_INFO } from '@/lib/inmail/general-question-prompt';
import { loadKnowledge } from '@/lib/inmail/knowledge';

/**
 * Agentens systemprompt: instruktioner.md plus samma tjänstebeskrivning och
 * länkregister som mejl-AI:n har. Byggs av scripts/agent-setup.mts, som
 * skickar den till OpenAIs Agents API — ändras något här måste skriptet köras igen.
 */
export function agentensInstruktioner(): string {
  const md = fs.readFileSync(path.join(process.cwd(), 'src/lib/agent/instruktioner.md'), 'utf8');
  return [
    md.trim(),
    '# Om Enkla Bokslut (fakta om tjänsten, för svar till kunder)',
    SERVICE_INFO.replace(/^DEL 1 – OM ENKLA BOKSLUT\n\n/, '').replace(/^Du är Erik, kundassistent på Enkla Bokslut\. /m, ''),
    loadKnowledge().trim(),
  ].filter(Boolean).join('\n\n');
}
