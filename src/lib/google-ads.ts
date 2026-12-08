// Google Ads-konverteringar. Taggen (gtag.js med AW-18617966515) laddas i
// layout.tsx; här skickas bara händelserna när något faktiskt har hänt.

const LEAD_SEND_TO = 'AW-18617966515/qk_QCNn728cdELO_3q1F';

/** Ett leadformulär har skickats och sparats (popupen, kontaktformuläret, boka möte). */
export function trackLeadConversion() {
  if (typeof window === 'undefined') return;
  const gtag = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof gtag !== 'function') return;
  gtag('event', 'conversion', {
    send_to: LEAD_SEND_TO,
    value: 1.0,
    currency: 'SEK',
  });
}
