/**
 * Det första mejlet till ett nytt lead — från popupen, kontaktformuläret och
 * Facebooks snabbformulär. Byggt om 2026-12-19 efter genomgången av flödet:
 *
 * - Ett tydligt nästa steg: en knapp, "Skapa ditt konto". Förut slutade mejlet
 *   med "kolla gärna in hemsidan", och det fanns ingen väg vidare i själva
 *   mejlet. 6 av 8 nya kunder i november–december skapade konto själva, så
 *   knappen leder dit. Svara på mejlet går fortfarande, och svaret landar i
 *   tråden som mail-AI:n bevakar.
 * - Inga löften om att vi hör av oss. Mejlet ersätter Tack-mejlet ("vi hör av
 *   oss inom kort"), som lovade något ingen gjorde automatiskt.
 * - Texten är Eriks egen från Facebook-mejlet (2026-12-05), med priset och
 *   knappen tillagda.
 *
 * Formen är som förut: går från Eriks Gmail och ska se ut som ett skrivet
 * mejl, så inga färger, ramar eller tabeller i brödtexten. Knappen är det enda
 * formgivna utöver signaturen — en enkel ruta som går att träffa med tummen.
 */

import { SIGNATURE_HTML } from './signature';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { signupUrl } from '@/lib/signupUrl';

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function prisStycke(): string {
  return baraArsbetalning()
    ? 'Priset är 399 kr i månaden. För 2026 betalas det årsvis, alltså 4 788 kr för '
      + 'hela året, och fakturan kommer först efter att bokslut och firmans deklaration är inlämnade.'
    : 'Priset är 399 kr i månaden eller 4 788 kr för hela året, och det finns ingen '
      + 'bindningstid.';
}

/**
 * Själva brödtexten efter inledningen. Exporteras också för AI:n som svarar på
 * anteckningen (anteckning-svar.ts), så att dess svar inte upprepar det som
 * redan står här.
 */
export const WELCOME_PARAGRAPHS = [
  'Hej,',

  'Kul att du är intresserad av EnklaBokslut!',

  'Vi startade enklabokslut efter att min kollega jobbat med redovisning för '
    + 'enskilda firmor vid sidan av hans vanliga jobb och inte riktigt förstod '
    + 'varför små firmor skulle betala lika mycket som stora…',

  'Vår tjänst fungerar så att du skickar in alla underlag (kvitton, fakturor '
    + 'med mera) via mejl eller direkt på vår uppladdningssida. Sedan bokför vi, '
    + 'sammanställer moms och NE-bilaga och lämnar in till Skatteverket. Alla delar '
    + 'ingår i priset och vi har inga "tillval" som kostar extra.',

  prisStycke(),

  'För att vara tydlig så följer vi exakt samma regler och gör samma sak, men '
    + 'inte på samma sätt!',
];

function knapp(href: string): string {
  return (
    '<p style="margin:22px 0;">'
    + `<a href="${escapeHtml(href)}" style="display:inline-block; background-color:#0a233d; color:#ffffff; `
    + 'font-weight:700; font-size:16px; text-decoration:none; padding:14px 28px; border-radius:8px;">'
    + 'Skapa ditt konto</a></p>'
  );
}

/**
 * Bygger mejlet. Inledningen skiljer sig beroende på varifrån personen kom,
 * resten är detsamma för alla.
 */
export function forstaMejlet(params: {
  /** Kontoskapandet fylls i med namn och mejl, så bara lösenordet är kvar. */
  email?: string | null;
  namn?: string | null;
  /** Stycket direkt efter hälsningen. */
  inledning: string;
  /** AI:ns svar på det personen skrev i formuläret, ren text. */
  svar?: string;
  /** False när svaret säger att firman inte passar. Då går bara svaret ut. */
  passar?: boolean;
}): { subject: string; html: string } {
  const firstName = params.namn?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hej ${escapeHtml(firstName)},` : 'Hej,';
  const svar = (params.svar ?? '').trim()
    ? params.svar!.trim().split(/\n\s*\n/).map((s) => escapeHtml(s.trim()).replace(/\n/g, '<br>'))
    : [];

  const subject = 'Lite kort om hur EnklaBokslut funkar';

  // Passar firman inte går bara svaret ut — ingen knapp till ett konto de inte
  // kan använda.
  if (svar.length && params.passar === false) {
    const html = [greeting, ...svar, 'Har du frågor är det bara att svara på det här mejlet.']
      .map((p) => `<p>${p}</p>`).join('\n') + '\n' + SIGNATURE_HTML;
    return { subject, html };
  }

  const link = signupUrl(baraArsbetalning() ? 'yearly' : null, { email: params.email, namn: params.namn });

  const html = [
    `<p>${greeting}</p>`,
    `<p>${params.inledning}</p>`,
    ...svar.map((p) => `<p>${p}</p>`),
    ...WELCOME_PARAGRAPHS.slice(2).map((p) => `<p>${p}</p>`),
    '<p>Vill du komma igång skapar du ditt konto här, det tar under en minut:</p>',
    knapp(link),
    '<p>Har du frågor är det bara att svara på det här mejlet.</p>',
  ].join('\n') + '\n' + SIGNATURE_HTML;

  return { subject, html };
}

/** Facebooks snabbformulär. */
export function leadWelcomeEmail(params: { email?: string | null; namn?: string | null } = {}) {
  return forstaMejlet({
    ...params,
    inledning: 'Jag såg precis att du svarat på vår annons, kul att du är intresserad:)',
  });
}

/** Popupen och kontaktformuläret på hemsidan. */
export function websiteWelcomeEmail(params: {
  email?: string | null;
  namn?: string | null;
  answeredQuestions: boolean;
  svar?: string;
  passar?: boolean;
}) {
  return forstaMejlet({
    email: params.email,
    namn: params.namn,
    svar: params.svar,
    passar: params.passar,
    inledning: params.answeredQuestions
      ? 'Tack för dina svar! Utifrån dem passar EnklaBokslut din firma.'
      : 'Kul att du är intresserad av EnklaBokslut!',
  });
}

/**
 * Mejlet till dem på ringlistan som sagt ja i telefon, Eriks egen text
 * (2026-12-06). Samma som Facebook-mejlet men inlett med samtalet. De har
 * pratat med oss men inte sett sajten, så "hemsidan" är en länk.
 */
const RINGLISTA_PARAGRAPHS = [
  'Hej,',

  'Tack för ett trevligt samtal!',

  'Bara lite kort om oss. Vi startade enklabokslut efter att min kollega jobbat '
    + 'med redovisning för enskilda firmor vid sidan av hans vanliga jobb och inte '
    + 'riktigt förstod varför små firmor skulle betala lika mycket som stora…',

  ...WELCOME_PARAGRAPHS.slice(3, 4),

  WELCOME_PARAGRAPHS[5],

  'Kolla gärna in <a href="https://www.enklabokslut.se/">hemsidan</a> för mer info '
    + 'eller svara på mailet och ställ dina frågor här.',

  'Bekräfta gärna att du fått mailet eftersom det ibland hamnar i skräpposten.',
];

export function ringlistaInfoEmail(): { subject: string; html: string } {
  const html = RINGLISTA_PARAGRAPHS.map((p) => `<p>${p}</p>`).join('\n') + '\n' + SIGNATURE_HTML;

  return { subject: 'Lite kort om hur EnklaBokslut funkar', html };
}
