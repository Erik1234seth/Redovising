/**
 * Öppnar Bli kund- eller Jag vill veta mer-popupen (KundFlode.tsx, som ligger i
 * layouten och alltså finns på alla publika sidor).
 *
 * Två sätt att öppna den, samma flöde oavsett var knappen sitter:
 *  - en knapp anropar oppnaKundflode('bli-kund', 'hero')
 *  - en vanlig länk till /?start=bli-kund&k=meny. Står besökaren redan på en
 *    sida med popupen fångas klicket upp och popupen öppnas utan sidbyte;
 *    annars laddas startsidan och popupen öppnas där.
 *
 * `knapp` säger vilken knapp som användes och sparas i qr_visits.
 */
export type Flode = 'bli-kund' | 'veta-mer';
/** Upplägget som är valt när popupen öppnas. Kunden kan ändra det där. */
export type Plan = 'monthly' | 'yearly';

export const KUNDFLODE_EVENT = 'oppna-kundflode';

export function oppnaKundflode(flode: Flode, knapp: string, plan?: Plan) {
  window.dispatchEvent(new CustomEvent(KUNDFLODE_EVENT, { detail: { flode, knapp, plan } }));
}

export function kundflodeHref(flode: Flode, knapp: string) {
  return `/?start=${flode}&k=${encodeURIComponent(knapp)}`;
}
