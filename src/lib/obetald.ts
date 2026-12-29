// Nekas kortet på ett månadsabonnemang ska kunden inte stängas ute direkt.
// Appen fungerar som vanligt i en månad med en notis överst, och låses sedan
// tills betalningen är gjord. Tidpunkten sätts av Stripe-webhooken.

const OBETALDA = ['past_due', 'unpaid'];

type Betalstatus = { subscription_status: string | null; obetald_sedan?: string | null };

export function arObetald(status: string | null | undefined): boolean {
  return OBETALDA.includes(status ?? '');
}

/** Dagen appen låses: samma datum månaden efter, eller månadens sista dag. */
export function lasesDatum(obetaldSedan: string): Date {
  const d = new Date(obetaldSedan);
  const dag = d.getDate();
  d.setMonth(d.getMonth() + 1);
  if (d.getDate() !== dag) d.setDate(0);
  return d;
}

/** Saknas tidpunkten hålls appen öppen: hellre det än att låsa ute någon för tidigt. */
export function harRespit(p: Betalstatus, nu: Date = new Date()): boolean {
  if (!arObetald(p.subscription_status)) return false;
  return !p.obetald_sedan || nu < lasesDatum(p.obetald_sedan);
}

/**
 * Kunden kan stänga notisen, men den kommer tillbaka efter en vecka så att
 * låsningen inte överraskar. Värdet gäller en viss nekad betalning: nekas en
 * senare syns notisen igen.
 */
const STANGD_DAGAR = 7;
export const stangdVarde = (obetaldSedan: string | null | undefined, nu: Date = new Date()) =>
  `${obetaldSedan ?? ''}|${nu.toISOString()}`;

export function arStangd(sparat: string | null, obetaldSedan: string | null | undefined, nu: Date = new Date()): boolean {
  const [sedan, stangd] = (sparat ?? '').split('|');
  return !!stangd && sedan === (obetaldSedan ?? '') && nu.getTime() - Date.parse(stangd) < STANGD_DAGAR * 86_400_000;
}

/** 'invoice' = årskund som får tillgång direkt och faktureras i efterhand. */
export function harTillgang(p: Betalstatus, nu: Date = new Date()): boolean {
  return ['active', 'trialing', 'invoice'].includes(p.subscription_status ?? '') || harRespit(p, nu);
}
