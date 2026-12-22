import { leverantorer, type Leverantorspost } from '@regelverk/las';

/**
 * Leverantörsdatabasen (regelverk/leverantorer.xlsx): byråns instruktioner för
 * hur just den leverantörens fakturor bokförs. Flöde söker i den med verktyget
 * sok_leverantor (./omgang/anrop), Kundsvar får träffen med i frågan.
 */

const MAX_TRAFFAR = 5;
/** Bolagsformer och länder säger inget om vilken leverantören är. */
const FYLLNAD = new Set(['ab', 'hb', 'kb', 'aktiebolag', 'ltd', 'limited', 'inc', 'llc', 'gmbh', 'oy', 'as', 'aps', 'bv', 'sa', 'plc', 'dac', 'publ', 'the', 'and', 'och', 'of', 'filial', 'sverige', 'sweden', 'europe', 'international', 'nordic']);

const nummer = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, '');
const ord = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !FYLLNAD.has(w));

/** Hur väl sökningen träffar: 3 samma nummer, 2 hela namnet, 1 samma första ord, 0 ingen träff. */
function traff(l: Leverantorspost, sok: string): number {
  const nr = nummer(sok);
  if (nr.length >= 8 && /\d{6}/.test(nr) && l.nummer.split(/[,;\n/]/).some((n) => nummer(n) === nr)) return 3;
  const a = ord(l.namn), b = ord(sok);
  if (!a.length || !b.length) return 0;
  const [kort, lang] = a.length <= b.length ? [a, b] : [b, a];
  if (kort[0] !== lang[0]) return 0;
  return kort.every((w) => lang.includes(w)) ? 2 : 1;
}

/** Leverantörerna som passar namnet eller numret, bäst först. */
export function sokLeverantor(sok: string): Leverantorspost[] {
  return leverantorer().map((l) => ({ l, p: traff(l, sok) })).filter((x) => x.p)
    .sort((x, y) => y.p - x.p).slice(0, MAX_TRAFFAR).map((x) => x.l);
}

/** En leverantör som AI:n får den. */
export const leverantorstext = (l: Leverantorspost) => [
  `Leverantör: ${l.namn}`,
  `Organisationsnummer/VAT: ${l.nummer || '—'}`,
  `Land: ${l.land || '—'}`,
  `Instruktion: ${l.instruktion}`,
  `Kopplade regler: ${l.regler.join(', ') || '—'}`,
].join('\n');

// ---------- verktyget ----------

/** Hur AI:n använder träffen. */
const FOLJ = 'Instruktionerna är byråns egna: följ dem, då är bedömningen klar för det de täcker. Kontrollera att det är samma bolag, ett annat VAT-nummer eller land kan ge en annan moms. Det instruktionen inte nämner prövar du mot reglerna. I loggen är uppgiften fortfarande raden på underlaget, och "Leverantörsdatabasen" står bland reglerna för de beslut som bygger på instruktionen.';

export const SOKVERKTYG = 'sok_leverantor';

/**
 * Verktyget som OpenAI får det. Namnen står i beskrivningen, så att AI:n bara
 * söker när leverantören finns: varje sökning är en extra vända med alla filer.
 * Hur instruktionen ska användas står här och i svaret (FOLJ), inte i
 * prompten — där gjorde den AI:n försiktigare med helt andra fakturor.
 */
export function sokverktyg() {
  return {
    type: 'function', name: SOKVERKTYG, strict: true,
    description: `Söker i byråns leverantörsdatabas och svarar med hur leverantörens fakturor ska bokföras. Databasen innehåller bara: ${leverantorer().map((l) => l.namn).join('; ')}. Är ett av underlagen från någon av dem söker du alltid innan du bokför det, alla i ett anrop. Annars söker du inte.`,
    parameters: {
      type: 'object', additionalProperties: false, required: ['sokningar'],
      properties: { sokningar: { type: 'array', items: { type: 'string' }, description: 'En leverantör per rad: namnet eller VAT-numret' } },
    },
  };
}

/** Kör verktyget. Svarar med texten till AI:n och vad den sökte på. */
export function korSokverktyg(argument: string): { sokningar: string[]; svar: string } {
  let sokningar: string[] = [];
  try {
    const a = JSON.parse(argument) as { sokningar?: unknown };
    if (Array.isArray(a.sokningar)) sokningar = a.sokningar.map(String).slice(0, 50);
  } catch { /* svaret nedan säger till */ }
  if (!sokningar.length) return { sokningar, svar: 'Sökningen var tom. Ange leverantörens namn eller VAT-nummer.' };
  const svar = sokningar.map((s) => ({ s, traffar: sokLeverantor(s) }));
  return {
    sokningar,
    svar: (svar.some((x) => x.traffar.length) ? `${FOLJ}\n\n` : '') + svar.map(({ s, traffar }) => {
      return `SÖKNING "${s}": ${traffar.length ? `\n${traffar.map(leverantorstext).join('\n\n')}` : 'finns inte i databasen. Bokför enligt reglerna och kontoplanen.'}`;
    }).join('\n\n'),
  };
}
