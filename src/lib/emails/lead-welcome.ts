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
 * - Två delar sedan 2026-12-20: AI:ns svar på det personen undrade, under egen
 *   rubrik, och en färdigskriven del om hur det går till, varför priset kan
 *   hållas och vad det kostar. Den färdiga delen säger samma sak som
 *   /prisforklaring och /om-oss; ändras de ska den här ändras med.
 *
 * Formen är som förut: går från Eriks Gmail och ska se ut som ett skrivet
 * mejl, så inga ramar eller tabeller i brödtexten. Små rubriker i fetstil gör
 * det lätt att hitta i, och knappen är en enkel ruta som går att träffa med
 * tummen.
 */

import { SIGNATURE_HTML } from './signature';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { signupUrl } from '@/lib/signupUrl';

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Står också i ringlistans mejl. */
const BAKGRUND =
  'Vi startade enklabokslut efter att min kollega jobbat med redovisning för '
  + 'enskilda firmor vid sidan av hans vanliga jobb och inte riktigt förstod '
  + 'varför små firmor skulle betala lika mycket som stora…';

interface Del {
  rubrik: string;
  stycken: string[];
}

/** Den färdigskrivna delen, lika för alla. Styckena är HTML. */
function fardigaDelar(): Del[] {
  const endastAr = baraArsbetalning();

  return [
    { rubrik: 'Kort om oss', stycken: [BAKGRUND] },
    {
      rubrik: 'Så går det till',
      stycken: [
        '1. Du skapar ett konto. Det tar en minut och du betalar inget då.<br>'
          + '2. Du lägger till oss som ombud hos Skatteverket, så att vi kan lämna in åt dig. Vi visar hur, steg för steg.<br>'
          + '3. Du mejlar in kvitton och fakturor när det passar dig, eller laddar upp dem i portalen. Ett foto med mobilen räcker.<br>'
          + '4. Vi bokför och sköter momsen. Är något oklart frågar vi dig, vi gissar aldrig.<br>'
          + '5. Efter årsskiftet gör vi bokslutet, NE-bilagan och firmans deklaration och lämnar in till Skatteverket.',
      ],
    },
    {
      rubrik: 'Därför kan vi hålla priset',
      stycken: [
        'Många byråer är byggda för aktiebolag, med årsredovisningar och löner, och tar betalt '
          + 'därefter. En enskild firma kräver betydligt mindre arbete än så.',
        'Vi tar bara emot enskilda firmor utan anställda som omsätter högst 3 miljoner kronor om '
          + 'året. Alla våra kunder följer samma förenklade regler, så vi kan arbeta på samma sätt '
          + 'för alla och låta tekniken ta rutinjobbet.',
        'Det är arbetssättet vi har gjort enklare, inte kontrollen. Vi följer exakt samma regler '
          + 'som andra byråer, och all bokföring och varje deklaration granskas innan något skickas '
          + 'till Skatteverket.',
      ],
    },
    {
      rubrik: 'Vad det kostar',
      stycken: [
        endastAr
          ? '399 kr i månaden exkl. moms. För 2026 betalar du hela årsbeloppet, 4 788 kr, efter att '
            + 'bokslut och firmans deklaration är inlämnade.'
          : '399 kr i månaden eller 4 788 kr för hela året, exkl. moms.',
        'Bokföring, moms, bokslut, NE-bilaga och firmans deklaration ingår. Det finns inga tillval '
          + 'som kostar extra och ingen bindningstid.',
      ],
    },
  ];
}

/**
 * Den färdigskrivna delen som ren text, för AI:n som svarar på anteckningen
 * (anteckning-svar.ts), så att svaret inte säger emot eller upprepar den.
 */
export function fardigText(): string {
  return fardigaDelar()
    .map((d) => [d.rubrik, ...d.stycken.map((t) => t.replace(/<br>/g, '\n'))].join('\n'))
    .join('\n\n');
}

function delHtml({ rubrik, stycken }: Del): string {
  return [
    `<p style="margin:26px 0 6px 0; font-size:16px; font-weight:700; color:#0a233d;">${rubrik}</p>`,
    ...stycken.map((t) => `<p style="margin:0 0 12px 0;">${t}</p>`),
  ].join('\n');
}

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
    ...(svar.length ? [delHtml({ rubrik: 'Svar på det du undrade', stycken: svar })] : []),
    ...fardigaDelar().map(delHtml),
    '<p style="margin:26px 0 0 0;">Vill du komma igång skapar du ditt konto här, det tar under en minut:</p>',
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

  `Bara lite kort om oss. ${BAKGRUND}`,

  'Vår tjänst fungerar så att du skickar in alla underlag (kvitton, fakturor '
    + 'med mera) via mejl eller direkt på vår uppladdningssida. Sedan bokför vi, '
    + 'sammanställer moms och NE-bilaga och lämnar in till Skatteverket. Alla delar '
    + 'ingår i priset och vi har inga "tillval" som kostar extra.',

  'För att vara tydlig så följer vi exakt samma regler och gör samma sak, men '
    + 'inte på samma sätt!',

  'Kolla gärna in <a href="https://www.enklabokslut.se/">hemsidan</a> för mer info '
    + 'eller svara på mailet och ställ dina frågor här.',

  'Bekräfta gärna att du fått mailet eftersom det ibland hamnar i skräpposten.',
];

export function ringlistaInfoEmail(): { subject: string; html: string } {
  const html = RINGLISTA_PARAGRAPHS.map((p) => `<p>${p}</p>`).join('\n') + '\n' + SIGNATURE_HTML;

  return { subject: 'Lite kort om hur EnklaBokslut funkar', html };
}
