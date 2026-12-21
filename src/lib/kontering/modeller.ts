import Anthropic from '@anthropic-ai/sdk';
import { openaiFetch } from '@/lib/ai-anrop';
import { loggaClaude, loggaOpenAI, type Anropsinfo } from '@/lib/ai-logg';

/**
 * Ett anrop med filer som svarar i ett fast format, hos OpenAI eller Claude.
 * Används av Kundsvar (./kundsvar). Flöde har sina egna anrop i ./omgang.
 */

export type Modell = 'gpt-6.2-sol' | 'claude-opus-5-5' | 'claude-sonnet-5-5';

export interface Svar<T> {
  data: T;
  /** Modellen som faktiskt svarade — kan skilja sig om Claude lämnade över vid en vägran. */
  modell: string;
}

let anthropic: Anthropic | null = null;
function claude() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY saknas');
  // SDK:n försöker själv igen vid 429 och överbelastning — fler gånger när flera filer körs samtidigt
  anthropic ??= new Anthropic({ maxRetries: 4 });
  return anthropic;
}

/**
 * Systemprompten i två delar: den fasta (instruktion och kontoplan) först och
 * det som skiljer mellan kunder sist, så att den fasta delen kan cachas och
 * inte läses om för varje rad.
 */
export interface System {
  fast: string;
  kund: string;
}

/**
 * Det som är samma för många anrop i rad — originaldokumentet och filens
 * andra transaktioner. Det läggs först i användarmeddelandet, före det som
 * gäller just den här transaktionen, så att båda leverantörerna kan cacha det.
 */
export type Del =
  | { typ: 'text'; text: string }
  | { typ: 'pdf'; namn: string; data: string }
  | { typ: 'bild'; mime: 'image/png' | 'image/jpeg'; data: string };

function gptDel(d: Del): unknown {
  if (d.typ === 'text') return { type: 'text', text: d.text };
  if (d.typ === 'pdf') return { type: 'file', file: { filename: d.namn, file_data: `data:application/pdf;base64,${d.data}` } };
  return { type: 'image_url', image_url: { url: `data:${d.mime};base64,${d.data}` } };
}

function claudeDel(d: Del): Anthropic.Beta.Messages.BetaContentBlockParam {
  if (d.typ === 'text') return { type: 'text', text: d.text };
  if (d.typ === 'pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.data } };
  return { type: 'image', source: { type: 'base64', media_type: d.mime, data: d.data } };
}

async function fragaGpt<T>(modell: string, system: System, delat: Del[], user: string, namn: string, schema: object, anrop: Anropsinfo): Promise<Svar<T>> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY saknas');

  const res = await openaiFetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: modell,
      reasoning_effort: 'high',
      response_format: { type: 'json_schema', json_schema: { name: namn, strict: true, schema } },
      messages: [
        { role: 'system', content: [system.fast, system.kund].filter(Boolean).join('\n\n') },
        { role: 'user', content: delat.length ? [...delat.map(gptDel), { type: 'text', text: user }] : user },
      ],
      max_completion_tokens: 32000,
    }),
  });
  if (!res.ok) throw new Error(`${modell} svarade ${res.status}: ${(await res.text()).slice(0, 300)}`);

  const json = await res.json();
  await loggaOpenAI(anrop, modell, json.usage);
  const choice = json.choices?.[0];
  if (choice?.message?.refusal) throw new Error(`${modell} vägrade: ${choice.message.refusal}`);
  if (choice?.finish_reason === 'length') throw new Error(`${modell} hann inte svara klart`);
  return { data: JSON.parse(choice?.message?.content ?? '') as T, modell: json.model ?? modell };
}

async function fragaClaude<T>(modell: string, system: System, delat: Del[], user: string, schema: object, anrop: Anropsinfo): Promise<Svar<T>> {
  // Tre cachepunkter: den fasta instruktionen, kunden och det delade
  // underlaget. Allt före en punkt läses ur cachen när nästa anrop börjar likadant.
  const cache = { type: 'ephemeral' as const, ttl: '1h' as const };
  const delar = delat.map(claudeDel);
  if (delar.length) delar[delar.length - 1] = { ...delar[delar.length - 1], cache_control: cache } as Anthropic.Beta.Messages.BetaContentBlockParam;
  // Strömmat, eftersom tänkandet kan ta längre tid än ett
  // vanligt anrop hinner vänta. Vid en vägran tar en annan modell över i
  // samma anrop (fallbacks), och vilken som svarade sparas.
  const stream = claude().beta.messages.stream({
    model: modell,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high', format: { type: 'json_schema', schema } },
    system: [
      { type: 'text', text: system.fast, cache_control: cache },
      ...(system.kund ? [{ type: 'text' as const, text: system.kund, cache_control: cache }] : []),
    ],
    messages: [{ role: 'user', content: [...delar, { type: 'text', text: user }] }],
  } as Anthropic.Beta.Messages.MessageCreateParamsStreaming);
  const msg = await stream.finalMessage();
  await loggaClaude(anrop, msg.model, msg.usage);

  if (msg.stop_reason === 'refusal') throw new Error(`${modell} vägrade svara`);
  if (msg.stop_reason === 'max_tokens') throw new Error(`${modell} hann inte svara klart`);
  const text = msg.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') throw new Error(`${modell} gav inget svar`);
  return { data: JSON.parse(text.text) as T, modell: msg.model };
}

export function fraga<T>(modell: Modell, o: { system: System; delat?: Del[]; user: string; namn: string; schema: object; anrop: Anropsinfo }): Promise<Svar<T>> {
  return modell.startsWith('gpt-')
    ? fragaGpt<T>(modell, o.system, o.delat ?? [], o.user, o.namn, o.schema, o.anrop)
    : fragaClaude<T>(modell, o.system, o.delat ?? [], o.user, o.schema, o.anrop);
}
