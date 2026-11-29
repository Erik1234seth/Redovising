/**
 * Underlagets beskrivande namn (bokforing_underlag.namn), som Flöde sätter när
 * filen lästs: datum först, så att filerna sorteras i tidsordning, sedan vad
 * det är.
 *
 *   2026-08-28 McDonald's Alingsås 348 kr
 *   2026-01-15–2026-11-12 Telinet Energi, 10 elfakturor
 *   Kontoutdrag Swedbank                     (inga datum i filen)
 *
 * Datumet räknas fram här ur transaktionernas datum — ett datum eller ett
 * spann — så att det alltid ser likadant ut. Texten skriver modellen (`titel`
 * i Flödes svar). Kundens filnamn (file_name) står kvar, och används när
 * namnet saknas.
 */

const MAX_TITEL = 60;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Tecken som inte får finnas i ett filnamn, och radbrytningar. */
function stada(text: string): string {
  return text.replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function underlagsnamn(titel: string, datum: (string | null | undefined)[]): string | null {
  let t = stada(titel);
  if (t.length > MAX_TITEL) t = `${t.slice(0, MAX_TITEL - 1).trimEnd()}…`;
  if (!t) return null;
  const d = [...new Set(datum.filter((x): x is string => !!x && ISO.test(x)))].sort();
  const forst = d[0];
  const sist = d[d.length - 1];
  const prefix = !forst ? '' : forst === sist ? forst : `${forst}–${sist}`;
  return prefix ? `${prefix} ${t}` : t;
}

const KRONOR = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });

/**
 * En titel ur transaktionerna, när modellen inte gav någon (svar från före
 * 2026-11-29): en affär blir "Motpart 348 kr", flera från samma motpart
 * "Motpart, 10 st", blandat "Motpart, Annan m.fl. (23 st)". Utan
 * transaktioner används modellens beskrivning av filen.
 */
export function reservtitel(transaktioner: { motpart?: string | null; belopp?: number | null; valuta?: string | null }[], vad: string): string {
  const motparter = [...new Set(transaktioner.map((t) => stada(t.motpart ?? '')).filter(Boolean))];
  if (!transaktioner.length || !motparter.length) return vad;
  if (transaktioner.length === 1) {
    const t = transaktioner[0];
    const valuta = !t.valuta || t.valuta.toUpperCase() === 'SEK' ? 'kr' : t.valuta.toUpperCase();
    return typeof t.belopp === 'number' ? `${motparter[0]} ${KRONOR.format(Math.abs(t.belopp))} ${valuta}` : motparter[0];
  }
  if (motparter.length === 1) return `${motparter[0]}, ${transaktioner.length} st`;
  return `${motparter.slice(0, 2).join(', ')}${motparter.length > 2 ? ' m.fl.' : ''} (${transaktioner.length} st)`;
}

/** Namnet när filen laddas ner: det beskrivande namnet med filens ändelse, annars kundens filnamn. */
export function nedladdningsnamn(u: { namn?: string | null; file_name: string }): string {
  if (!u.namn?.trim()) return u.file_name;
  const andelse = u.file_name.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toLowerCase();
  return andelse ? `${stada(u.namn)}.${andelse}` : stada(u.namn);
}
