import { kostnadClaude, kostnadOpenAI, loggaClaude, loggaOpenAI, type Anropsinfo } from '@/lib/ai-logg';
import { MODELL, byggFortsattning, byggKropp as byggGpt, type Indatafil } from './anrop';
import * as claude from './claude';
import * as openai from './openai';
import type { Svarsstatus, Vantelage } from './openai';
import { FONSTER } from './svarstid';

/**
 * Modellerna Flöde kan köra med, bakom samma gränssnitt. Instruktionen, reglerna,
 * formatet och prövningen av svaret är desamma; det som skiljer är hur filerna
 * laddas upp och hur anropet skickas och hämtas.
 *
 *   gpt-6.2-sol      OpenAI, bakgrundsläget (fullpris, svar på några minuter, eller
 *                    billigare inom 2 eller 8 timmar, se ./svarstid)
 *   claude-opus-5-5  Claude, Batch-API:t (halva priset, svar när batchen körts)
 */

export const FLODESMODELLER = [MODELL, claude.CLAUDE_MODELL] as const;
export type Flodesmodell = (typeof FLODESMODELLER)[number];

export const arFlodesmodell = (m: unknown): m is Flodesmodell => FLODESMODELLER.includes(m as Flodesmodell);

/** Modeller Flöde kört med förut. Deras konteringar finns kvar och gäller tills filen körs om. */
export const TIDIGARE_FLODESMODELLER = ['gpt-6.1-sol'] as const;

export interface Leverantor {
  modell: Flodesmodell;
  /** Högst så många filer per anrop. */
  maxFiler: number;
  /** Om filtypen går att skicka, annars varför inte. */
  tarEmot(mime: string): string | null;
  laddaUpp(namn: string, bytes: Buffer, mime: string, typ: 'bild' | 'dokument'): Promise<string>;
  raderaFil(id: string): Promise<void>;
  byggKropp(kund: string, indata: Indatafil[]): object;
  /** `vanta`: billigare svar inom ett fönster. Claude bryr sig inte om det. */
  skicka(kropp: object, vanta?: Vantelage | null): Promise<string>;
  hamtaSvar(id: string): Promise<Svarsstatus>;
  /** Skickar svaren på AI:ns sökningar. Svarar med det nya svarets id. */
  fortsatt(forra: string, svar: { id: string; svar: string }[], sista: boolean, vanta?: Vantelage | null): Promise<string>;
  avbryt(id: string): Promise<void>;
  /** Loggar anropet i ai_anrop och svarar med kostnaden i dollar. */
  logga(anrop: Anropsinfo, svar: Pick<Extract<Svarsstatus, { klar: true }>, 'usage' | 'modell' | 'sokningar'>, vanta?: Vantelage | null): Promise<number | null>;
}

const gpt: Leverantor = {
  modell: MODELL,
  // Svaret har 128 000 tokens med tänkandet; 60 filer tog 43 000
  maxFiler: 150,
  tarEmot: () => null,
  laddaUpp: (namn, bytes, mime, typ) => openai.laddaUpp(namn, bytes, mime, typ === 'bild' ? 'vision' : 'user_data'),
  raderaFil: openai.raderaFil,
  byggKropp: byggGpt,
  skicka: openai.skickaIBakgrunden,
  hamtaSvar: openai.hamtaSvar,
  fortsatt: (forra, svar, sista, vanta) => openai.skickaIBakgrunden(byggFortsattning(forra, svar, sista), vanta),
  avbryt: openai.avbryt,
  async logga(anrop, svar, vanta) {
    const extra = { webbsokningar: svar.sokningar.length, rabatt: vanta ? FONSTER[vanta.fonster].rabatt : 0 };
    await loggaOpenAI(anrop, svar.modell || MODELL, svar.usage, extra);
    return kostnadOpenAI(svar.modell || MODELL, svar.usage, extra);
  },
};

const opus: Leverantor = {
  modell: claude.CLAUDE_MODELL,
  // Claude har ett tak för antalet bilder per anrop; 100 ligger säkert under det
  maxFiler: 100,
  tarEmot: (mime) => (mime.startsWith('image/') || mime === 'application/pdf' ? null : 'Claude läser inte Word-filer — kör filen med GPT'),
  laddaUpp: (namn, bytes, mime) => claude.laddaUpp(namn, bytes, mime),
  raderaFil: claude.raderaFil,
  byggKropp: claude.byggKropp,
  skicka: (kropp) => claude.skicka(kropp),
  hamtaSvar: claude.hamtaSvar,
  // Claude får hela leverantörsdatabasen från början (./claude) och söker aldrig
  fortsatt: () => Promise.reject(new Error('Claude söker inte i leverantörsdatabasen')),
  avbryt: claude.avbryt,
  async logga(anrop, svar) {
    await loggaClaude(anrop, svar.modell || claude.CLAUDE_MODELL, svar.usage, { batch: true });
    return kostnadClaude(svar.modell || claude.CLAUDE_MODELL, svar.usage, { batch: true });
  },
};

export function leverantor(modell: string | null | undefined): Leverantor {
  return modell === claude.CLAUDE_MODELL ? opus : gpt;
}
