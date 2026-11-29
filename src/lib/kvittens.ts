import type { DeklTyp } from '@/lib/deadlines';

/**
 * Skatteverkets kvittens, läst ur PDF:en som sparas efter inlämningen.
 *
 * Kvittensen för momsdeklarationen innehåller (2026-11) bland annat
 * "Organisationsnummer ÅÅMMDD-NNNN", "Redovisningsperiod Juli - September 2026",
 * kvittensnumret, tiden och en rad per ruta: "Utgående moms 25%  10  12 500".
 * Kvittenserna för periodisk sammanställning och NE har vi inte sett än, så
 * tolkningen letar efter samma sorts uppgifter var de än står.
 *
 * Inget skickas till någon AI. En bild eller en PDF utan text går inte att
 * läsa, och då får man godkänna kvittensen själv.
 */

export interface Kvittens {
  /** Vilken deklaration kvittensen gäller, om det går att se. */
  typ: DeklTyp | null;
  /** Alla person- och organisationsnummer i kvittensen, som tio siffror. */
  nummer: string[];
  /** Perioden som den står, och som periodnyckel ("2026-10", "2026-K3", "2026"). */
  period: { text: string; nyckel: string | null } | null;
  /** Rutornas belopp: { "05": 218660, "49": 27190 }. */
  rutor: Record<string, number>;
  inlamnad: string | null;
  kvittensnummer: string | null;
  /** Ingen text alls i filen, som en bild eller en inskannad PDF. */
  olasbar: boolean;
}


const MANADER = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const MANAD = MANADER.join('|');

/** Tio siffror ur ett person- eller organisationsnummer, eller ett svenskt momsnummer (SE…01). */
export function tioSiffror(nr: string | null | undefined): string | null {
  const s = (nr ?? '').toUpperCase().replace(/^SE/, '').replace(/\D/g, '');
  if (s.length === 12 && /^(16|19|20)/.test(s)) return s.slice(2);
  if (s.length === 12 && s.endsWith('01')) return s.slice(0, 10);
  if (s.length === 10) return s;
  return null;
}

/** "Juli - September 2026" → "2026-K3", "Oktober 2026" → "2026-10", "Januari - December 2026" → "2026". */
function periodnyckel(fran: number, till: number, ar: number): string | null {
  const pad = (m: number) => String(m).padStart(2, '0');
  if (fran === till) return `${ar}-${pad(fran)}`;
  if (fran === 1 && till === 12) return String(ar);
  if (till - fran === 2 && fran % 3 === 1) return `${ar}-K${(fran + 2) / 3}`;
  return null;
}

export function tolkaKvittens(raderIn: string[]): Kvittens {
  const rader = raderIn.map((r) => r.replace(/[  ]/g, ' '));
  const text = rader.join('\n');
  const liten = text.toLowerCase();

  const typ: DeklTyp | null = /periodisk sammanställning/.test(liten) ? 'ps'
    : /momsdeklaration/.test(liten) ? 'moms'
      : /\bne-bilaga|\bne\b|inkomstdeklaration/.test(liten) ? 'ne' : null;

  const nummer = new Set<string>();
  for (const m of text.matchAll(/(?<![\d-])(\d{6}|\d{8})-(\d{4})(?![\d-])/g)) {
    const t = tioSiffror(m[1] + m[2]);
    if (t) nummer.add(t);
  }
  for (const m of text.matchAll(/\bSE\s?(\d{10})01\b/gi)) nummer.add(m[1]);
  // Kvittensnumret slutar med numret i tolv siffror: "ÅÅÅÅMMDD HHMMSS ÅÅÅÅMMDDNNNN"
  const kvittensnummer = text.match(/\b\d{8} \d{6} \d{12}\b/)?.[0] ?? null;
  if (kvittensnummer) { const t = tioSiffror(kvittensnummer.slice(-12)); if (t) nummer.add(t); }

  // Perioden: "Juli - September 2026" eller "Oktober 2026", men inte ett datum som "12 november 2026".
  // Ett långt tal före går bra — kvittensnumret står på samma rad som perioden.
  let period: Kvittens['period'] = null;
  const intervall = new RegExp(`(?<!(?:^|\\D)\\d{1,2}\\s)\\b(${MANAD})(?:\\s*[-\\u2010-\\u2015\\u2212]\\s*(${MANAD}))?\\s+(\\d{4})\\b`, 'gi');
  for (const m of text.matchAll(intervall)) {
    const fran = MANADER.indexOf(m[1].toLowerCase()) + 1;
    const till = m[2] ? MANADER.indexOf(m[2].toLowerCase()) + 1 : fran;
    period = { text: m[0], nyckel: periodnyckel(fran, till, Number(m[3])) };
    break;
  }
  if (!period) {
    const kod = text.match(/\b(?:inkomstår|beskattningsår)\s+(\d{4})\b/i);
    if (kod) period = { text: kod[0], nyckel: kod[1] };
  }

  // Rutorna: de två sista kolumnerna på raden är rutans nummer och beloppet
  const rutor: Record<string, number> = {};
  for (const rad of rader) {
    const delar = rad.split('\t').map((d) => d.trim()).filter(Boolean);
    if (delar.length < 2) continue;
    const [ruta, belopp] = delar.slice(-2);
    if (!/^\d{2}$/.test(ruta) || !/^[-−]?(0|[1-9]\d{0,2}( \d{3})*)$/.test(belopp)) continue;
    rutor[ruta] = Number(belopp.replace(/[ −]/g, (c) => (c === '−' ? '-' : '')));
  }

  const inlamnad = text.match(/\b\d{4}-\d{2}-\d{2} \d{2}:\d{2}\b/)?.[0] ?? null;

  return { typ, nummer: [...nummer], period, rutor, inlamnad, kvittensnummer, olasbar: !text.trim() };
}
