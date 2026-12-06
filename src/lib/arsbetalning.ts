// Fram till och med april tar vi bara emot nya kunder på årsbetalning. Annars
// kan man teckna månadsvis inför bokslutet, betala 399 kr en månad och få hela
// årsbokslutet — och sedan säga upp.
//
// Priset kommuniceras fortfarande som 399 kr/mån (det är vad annonserna säger),
// men det betalas som en klumpsumma för hela årets tolv månader: 4 788 kr.
//
// Befintliga månadskunder påverkas inte. Från MANADSBETALNING_FRAN visas
// månadsvalet igen av sig självt.
export const MANADSBETALNING_FRAN = new Date('2027-05-01T00:00:00+02:00');

export function baraArsbetalning(nu: Date = new Date()): boolean {
  return nu < MANADSBETALNING_FRAN;
}

/** Räkenskapsåret som bara går att betala årsvis. Står i texterna på sajten. */
export const ARSBETALNING_AR = 2026;

/** Meningen som står överallt där årsbetalningen nämns. */
export const ARSBETALNING_TEXT = `För ${ARSBETALNING_AR} finns bara årsbetalning.`;

/** Instruktion till mejl-, sms- och AI-medarbetaren när bara årsbetalning gäller. */
export const ARSBETALNING_PROMPT = `För ${ARSBETALNING_AR} finns bara årsalternativet: vi tar (fram till och med april) bara emot nya kunder på årsbetalning, inte månadsvis. Säg det tydligt, t.ex. "För ${ARSBETALNING_AR} finns bara årsbetalning". Priset är 399 kr per månad exklusive moms, men det betalas årsvis för årets alla tolv månader: 4 788 kr för hela året. Nämn det som 399 kr/mån som betalas årsvis (4 788 kr för hela året). Erbjud inte månadsbetalning för nya kunder. Frågar någon varför: bokslutet och deklarationen gäller hela kalenderåret, så det är hela året vi tar betalt för. Befintliga månadskunder fortsätter som förut.`;
