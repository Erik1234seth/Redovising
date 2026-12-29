import { B_FALT, type BKod } from './ne';

/**
 * Förra årets NE-bilaga (SKV 2161) som den laddas ner hos Skatteverket, läst
 * ur PDF:ens text. Ingen AI: varje ruta har sin beteckning (B1–B16, R1–R48)
 * och beloppet står till höger om den på samma rad.
 *
 * Det den ger till årets bokslut är ingående balanser (B-rutorna), underskottet
 * som följer med (R48 → R24) och avdraget för egenavgifter som ska återföras
 * (R43 → R40). Läses en gång (./las) och sparas på underlaget.
 */

export interface ForraNe {
  /** Inkomståret bilagan gäller. */
  ar: number;
  fran: string;
  till: string;
  /** Tio siffror. */
  personnummer: string | null;
  /** Ifyllda rutor, "B10" → -43708. Tomma rutor saknas. */
  rutor: Record<string, number>;
  /** Det som inte går ihop i bilagan. Tomt när summorna stämmer. */
  fel: string[];
}

/** En textbit på sidan. x och y räknas från nedre vänstra hörnet. */
export interface Textbit { sida: number; x: number; y: number; hojd: number; text: string }

const BELOPP = /^[-−–]?\s?\d{1,3}(\s?\d{3})*$/;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const kr = new Intl.NumberFormat('sv-SE');

/** Null när det inte är en NE-bilaga med läsbar text. */
export function tolkaForraNe(bitar: Textbit[]): ForraNe | null {
  const etiketter = bitar.filter((b) => /^(B([1-9]|1[0-6])|R([1-9]|[1-3]\d|4[0-8]))$/.test(b.text));
  // Alla 64 rutorna finns på blanketten; saknas flera är det något annat eller en bild
  if (new Set(etiketter.map((e) => e.text)).size < 60) return null;

  const rutor: Record<string, number> = {};
  const fel: string[] = [];
  for (const e of etiketter) {
    // Två spalter: beloppet till en ruta i vänster spalt ligger före högerspaltens beteckningar
    const hoger = Math.min(...etiketter.filter((x) => x.sida === e.sida && x.x > e.x + 100).map((x) => x.x), Infinity);
    const varde = bitar.filter((b) => b.sida === e.sida && b.x > e.x + 20 && b.x < hoger && Math.abs(b.y - e.y) <= 4
      // Fotnoterna är också siffror, men mindre
      && b.hojd >= 8 && BELOPP.test(b.text));
    if (varde.length > 1) fel.push(`Ruta ${e.text} gick inte att läsa`);
    else if (varde.length) rutor[e.text] = Number(varde[0].text.replace(/\s/g, '').replace(/[−–]/, '-'));
  }

  const datum = bitar.filter((b) => b.sida === 1 && DATUM.test(b.text)).sort((a, b) => b.y - a.y || a.x - b.x);
  // Räkenskapsåret står överst, på samma rad. Dagen då blanketten fylldes i står under.
  const [fran, till] = datum.length >= 2 && Math.abs(datum[0].y - datum[1].y) <= 4 ? [datum[0].text, datum[1].text] : ['', ''];
  if (!till) return null;
  const pnr = bitar.find((b) => b.sida === 1 && /^(\d{2})?\d{6}[-+]?\d{4}$/.test(b.text.replace(/\s/g, '')))?.text.replace(/\D/g, '').slice(-10) ?? null;

  const v = (r: string) => rutor[r] ?? 0;
  const summa = (...r: string[]) => r.reduce((s, x) => s + v(x), 0);
  const prova = (vad: string, raknat: number, star: number) => {
    // Hela kronor avrundas var för sig, så några kronor får skilja
    if (Math.abs(raknat - star) > 5) fel.push(`${vad} går inte ihop: rutorna ger ${kr.format(raknat)} kr men det står ${kr.format(star)} kr`);
  };
  const tillgangar = summa('B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9');
  const skulder = summa('B11', 'B12', 'B13', 'B14', 'B15', 'B16');
  prova('Balansräkningen (B10)', tillgangar - skulder, v('B10'));
  prova('Resultatet (R11)', summa('R1', 'R2', 'R3', 'R4') - summa('R5', 'R6', 'R7', 'R8', 'R9', 'R10'), v('R11'));

  return { ar: Number(till.slice(0, 4)), fran, till, personnummer: pnr, rutor, fel };
}

/** Det som är sparat på underlaget: bilagan, eller att filen inte gick att läsa. */
export type SparadNe = ForraNe | { olasbar: true };

/** Bilagan när den går att använda för inkomståret, annars varför inte. */
export function forraNeFor(sparad: SparadNe | null | undefined, ar: number, orgNr: string | null | undefined): { ne: ForraNe | null; varningar: string[] } {
  if (!sparad) return { ne: null, varningar: [] };
  if ('olasbar' in sparad) return { ne: null, varningar: ['Förra årets NE-bilaga gick inte att läsa av. Ladda upp den som PDF från Skatteverket, eller fyll i ingående balans för hand.'] };
  const nr = (orgNr ?? '').replace(/\D/g, '').slice(-10);
  if (sparad.personnummer && nr && sparad.personnummer !== nr) return { ne: null, varningar: ['Den uppladdade NE-bilagan har ett annat personnummer än kunden och används inte.'] };
  // Bilagan för året man tittar på är redan inlämnad, och säger inget om årets ingående balans
  if (sparad.ar === ar) return { ne: null, varningar: [] };
  if (sparad.ar !== ar - 1) return { ne: null, varningar: [`Den uppladdade NE-bilagan gäller ${sparad.ar} och används inte. Ladda upp den för ${ar - 1}.`] };
  return { ne: sparad, varningar: sparad.fel.map((f) => `Förra årets NE-bilaga: ${f}`) };
}

/** Bilagans utgående balanser som ingående per B-rad. */
export function ibFranNe(ne: ForraNe): Partial<Record<BKod, number>> {
  return Object.fromEntries(B_FALT.map((f) => [f.kod, ne.rutor[f.rad] ?? 0])) as Partial<Record<BKod, number>>;
}
