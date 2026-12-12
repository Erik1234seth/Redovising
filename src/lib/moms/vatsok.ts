import { openaiFetch } from '@/lib/ai-anrop';
import { kostnadOpenAI, loggaOpenAI } from '@/lib/ai-logg';
import { EU_LAND, normaliseraVat, vatFel } from './periodisk';

/**
 * Hittar köparens VAT-nummer till periodisk sammanställning, utan att någon
 * behöver skriva in det:
 *
 * 1. Kundens eget kundregister i appen (tabellen kunder), där org.nr och land
 *    ofta räcker för att bilda numret — DK + CVR, till exempel.
 * 2. Annars en webbsökning med köparens namn. Tyska företag har sitt
 *    USt-IdNr i Impressum, och många andra har numret på sin webbplats.
 *
 * Inget nummer sparas utan att EU:s register VIES säger att det är giltigt.
 * VIES visar också vem numret tillhör, och det sparas med numret så att man
 * kan se att det är rätt företag.
 */

const MODELL = 'gpt-6.2-sol';

/** Landets namn i kundregistret → landskoden i VAT-numret. */
const LANDKOD = new Map<string, string>(Object.entries(EU_LAND).map(([kod, namn]) => [namn.toLowerCase(), kod]));
LANDKOD.set('holland', 'NL').set('germany', 'DE').set('denmark', 'DK').set('netherlands', 'NL').set('france', 'FR')
  .set('spain', 'ES').set('italy', 'IT').set('austria', 'AT').set('belgium', 'BE').set('finland', 'FI').set('poland', 'PL')
  .set('portugal', 'PT').set('ireland', 'IE').set('greece', 'EL').set('deutschland', 'DE').set('danmark', 'DK');

export interface Vies { giltig: boolean | null; namn: string; adress: string }

/** Frågar VIES. giltig är null när landets register inte svarar just nu. */
export async function vies(vat: string): Promise<Vies> {
  try {
    const res = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${vat.slice(0, 2)}/vat/${encodeURIComponent(vat.slice(2))}`,
      { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { giltig: null, namn: '', adress: '' };
    const j = await res.json();
    if (j.userError && !['VALID', 'INVALID'].includes(j.userError)) return { giltig: null, namn: '', adress: '' };
    const ren = (s: unknown) => (typeof s === 'string' && s !== '---' ? s.replace(/\s*\n\s*/g, ', ').replace(/,\s*$/, '').trim() : '');
    return { giltig: !!j.isValid, namn: ren(j.name), adress: ren(j.address) };
  } catch {
    return { giltig: null, namn: '', adress: '' };
  }
}

const nyckel = (namn: string) => namn.toLowerCase().replace(/[^a-z0-9åäöæøü]/g, '');

/** Numret ur kundregistret: kundens VAT-nummer, annars org.nr ihop med ett EU-land. */
export function franKundregister(namn: string, kunder: { namn: string | null; org_nr: string | null; land: string | null; vat_nr?: string | null }[]): string | null {
  const k = kunder.find((x) => x.namn && nyckel(x.namn) === nyckel(namn));
  const vat = normaliseraVat(k?.vat_nr);
  if (vat && !vatFel(vat)) return vat;
  if (!k?.org_nr) return null;
  const nr = normaliseraVat(k.org_nr);
  if (!vatFel(nr)) return nr;
  const kod = LANDKOD.get((k.land ?? '').trim().toLowerCase());
  if (!kod) return null;
  const bildat = `${kod}${nr.replace(/^[A-Z]{2}/, '')}`;
  return vatFel(bildat) ? null : bildat;
}

export interface Webbsvar { vat: string | null; foretag: string; kalla: string; motivering: string; kostnad: number | null }

/** Letar på webben efter köparens VAT-nummer. Svarar med null när inget säkert nummer hittades. */
export async function sokPaWebben(namn: string, ledtradar: string[], userId: string): Promise<Webbsvar> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY saknas');
  const body = {
    model: MODELL,
    reasoning: { effort: 'low' },
    instructions: [
      'Du hittar EU-momsregistreringsnummer (VAT-nummer, USt-IdNr, CVR, BTW, TVA, P.IVA) för företag.',
      'Ett svenskt företag har sålt tjänster (oftast DJ-spelningar och musik) till företaget och behöver köparens nummer till Skatteverkets periodiska sammanställning.',
      'Sök på webben: företagets egen webbplats (Impressum, kontakt, villkor), handelsregister och företagsdatabaser.',
      'Svara bara med ett nummer du sett på en sida som tydligt gäller just det här företaget. Gissa aldrig och bilda inte ett nummer ur ett annat registreringsnummer (Steuernummer, HRB) — då är vat null.',
      'Numret ska ha landskod först, utan mellanslag och punkter, t.ex. DE123456789. Grekland är EL.',
    ].join('\n'),
    input: [{ role: 'user', content: [{ type: 'input_text', text: `Företag: ${namn}\nUr bokföringen: ${ledtradar.join(' | ').slice(0, 600)}` }] }],
    tools: [{ type: 'web_search' }],
    text: {
      format: {
        type: 'json_schema', name: 'vat', strict: true,
        schema: {
          type: 'object', additionalProperties: false, required: ['vat', 'foretag', 'kalla', 'motivering'],
          properties: {
            vat: { type: ['string', 'null'], description: 'VAT-numret med landskod, eller null' },
            foretag: { type: 'string', description: 'Företagets registrerade namn enligt källan' },
            kalla: { type: 'string', description: 'Adressen till sidan där numret står, tom om inget hittades' },
            motivering: { type: 'string', description: 'En mening om varför numret hör till företaget, eller varför inget hittades' },
          },
        },
      },
    },
    max_output_tokens: 6000,
  };
  const res = await openaiFetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`OpenAI svarade ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const output = (json.output ?? []) as { type: string; content?: { type: string; text?: string }[] }[];
  const webbsokningar = output.filter((u) => u.type === 'web_search_call').length;
  await loggaOpenAI({ steg: 'periodisk-vat', userId }, String(json.model ?? MODELL), json.usage, { webbsokningar });
  const kostnad = kostnadOpenAI(String(json.model ?? MODELL), json.usage, { webbsokningar });
  const text = output.filter((u) => u.type === 'message').flatMap((u) => u.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('');
  try {
    const s = JSON.parse(text) as { vat: string | null; foretag: string; kalla: string; motivering: string };
    const vat = normaliseraVat(s.vat) || null;
    return { vat: vat && !vatFel(vat) ? vat : null, foretag: s.foretag ?? '', kalla: s.kalla ?? '', motivering: s.motivering ?? '', kostnad };
  } catch {
    return { vat: null, foretag: '', kalla: '', motivering: 'Svaret gick inte att läsa', kostnad };
  }
}
