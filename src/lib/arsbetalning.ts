// Strömbrytaren för "bara årsbetalning". Den gällde nya kunder 6–28 december
// 2026. Erik slog av den 2026-12-29: alla ska alltid kunna välja månad eller år.
// Den som blir kund mitt i året betalar även för de tidigare månaderna när
// bokslutet lämnas in (se /prisforklaring och villkoren).
//
// Sätt ett datum framåt i tiden för att slå på den igen; då byts texterna på
// sajten, i mejlen och i AI:ns instruktioner.
export const MANADSBETALNING_FRAN = new Date('2026-12-29T00:00:00+01:00');

export function baraArsbetalning(nu: Date = new Date()): boolean {
  return nu < MANADSBETALNING_FRAN;
}

/** Räkenskapsåret som bara går att betala årsvis. Står i texterna på sajten. */
export const ARSBETALNING_AR = 2026;

/** Meningen som står överallt där årsbetalningen nämns. */
export const ARSBETALNING_TEXT = `För ${ARSBETALNING_AR} finns bara årsbetalning.`;

/** Instruktion till mejl-, sms- och AI-medarbetaren när bara årsbetalning gäller. */
export const ARSBETALNING_PROMPT = `För ${ARSBETALNING_AR} finns bara årsalternativet: vi tar (fram till och med april) bara emot nya kunder på årsbetalning, inte månadsvis. Säg det tydligt, t.ex. "För ${ARSBETALNING_AR} finns bara årsbetalning". Priset är 399 kr per månad exklusive moms, men det betalas årsvis för årets alla tolv månader: 4 788 kr för hela året. Nämn det som 399 kr/mån som betalas årsvis (4 788 kr för hela året). Erbjud inte månadsbetalning för nya kunder. Frågar någon varför: bokslutet och deklarationen gäller hela kalenderåret, så det är hela året vi tar betalt för. Befintliga månadskunder fortsätter som förut.`;
