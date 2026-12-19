// Google Ads-konverteringar. Taggen (gtag.js med AW-18617966515) laddas i
// layout.tsx; här skickas bara händelserna när något faktiskt har hänt.
//
// Varje händelse har en egen konverteringsåtgärd i Google Ads sedan
// 2026-12-19, så att en ny kund inte räknas som lika mycket värd som någon
// som bara vill ha ett mejl. Värdena (kr) ställs in på åtgärderna i Google Ads
// och skickas inte härifrån, så att de bara behöver ändras på ett ställe.

const KONVERTERING = {
  /** Bli kund – konto skapat (primär). */
  kund: 'AW-18617966515/c-UlCP-79c8dELO_3q1F',
  /** Lead – info via mejl. */
  leadMejl: 'AW-18617966515/gzyJCIK89c8dELO_3q1F',
  /** Lead – vill bli uppringd. */
  leadRing: 'AW-18617966515/35DCCIW89c8dELO_3q1F',
  /** Bli kund – mejl ifyllt, steg 1 (sekundär, bara för observation). */
  bliKundMejl: 'AW-18617966515/VVDpCIi89c8dELO_3q1F',
  /** Lead – kontaktformulär (startsidan, /kontakt, boka möte). */
  kontaktformular: 'AW-18617966515/qk_QCNn728cdELO_3q1F',
} as const;

export type Konvertering = keyof typeof KONVERTERING;

/**
 * Skickar en konvertering. Löftet löses när Google tagit emot den, eller
 * senast efter en sekund (annonsblockerare, långsamt nät). Vänta in det bara
 * när sidan ska bytas direkt efteråt, annars kan händelsen dö med sidan.
 * Kastar aldrig: mätningen får inte stoppa besökaren.
 */
export function trackConversion(namn: Konvertering): Promise<void> {
  return new Promise((klar) => {
    if (typeof window === 'undefined') return klar();
    const gtag = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
    if (typeof gtag !== 'function') return klar();
    setTimeout(klar, 1000);
    try {
      gtag('event', 'conversion', {
        send_to: KONVERTERING[namn],
        event_callback: () => klar(),
      });
    } catch {
      klar();
    }
  });
}
