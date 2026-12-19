// Signup-sidan ligger på app-subdomänen och är alltså ett eget origin. Valet av
// upplägg kan därför inte skickas vidare via sessionStorage — det följer med i
// URL:en som ?plan=, och plockas upp av signup-sidan på andra sidan.
export type BillingPeriod = 'monthly' | 'yearly';

const SIGNUP_URL = 'https://app.enklabokslut.se/auth/signup';

/** Tolkar en ?plan=-parameter. Allt annat än de två giltiga värdena blir null. */
export function parsePlan(value: string | null | undefined): BillingPeriod | null {
  return value === 'monthly' || value === 'yearly' ? value : null;
}

/**
 * Lokalt går länken till app.localhost på samma port, så att hela vägen från
 * popupen till registreringen går att prova utan att hamna i produktion.
 */
function base(): string {
  if (typeof window !== 'undefined') {
    const { hostname, port, protocol } = window.location;
    if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
      return `${protocol}//app.localhost${port ? `:${port}` : ''}/auth/signup`;
    }
  }
  return SIGNUP_URL;
}

/**
 * Länken till registreringen. Namn och mejl fylls i åt besökaren när de redan
 * skrivit dem — i popupen eller i formuläret som mejlet kom från — så att det
 * bara är lösenordet kvar.
 *
 * De ligger efter # och inte i ?-delen: fragmentet skickas aldrig till servern
 * och hamnar alltså varken i Vercels loggar eller i Google Analytics sidadress.
 */
export function signupUrl(
  plan?: BillingPeriod | null,
  prefill?: { email?: string | null; namn?: string | null },
): string {
  const query = new URLSearchParams();
  if (plan) query.set('plan', plan);
  const hash = new URLSearchParams();
  if (prefill?.email?.trim()) hash.set('email', prefill.email.trim());
  if (prefill?.namn?.trim()) hash.set('namn', prefill.namn.trim());
  const q = query.toString();
  const h = hash.toString();
  return `${base()}${q ? `?${q}` : ''}${h ? `#${h}` : ''}`;
}
