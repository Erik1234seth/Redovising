/**
 * Välkomstmejlet till nya leads från Facebooks snabbformulär.
 *
 * Skickades tidigare av Zapier, vilket gjorde det osynligt för adminpanelen.
 * Nu går det härifrån tillsammans med välkomst-SMS:et, så att båda hamnar i
 * personens tidslinje.
 *
 * SMS:et säger uttryckligen "vi har precis skickat ett mejl till dig", så det
 * här mejlet är det som bär innehållet — SMS:et pekar bara hit.
 *
 * Medvetet utan formgivning: ingen logotyp, inga färger, inga ramar. Mejlet
 * går från Eriks egen Gmail och ska se ut som om han skrivit det i fönstret,
 * för det är den sortens mejl man svarar på. Ett nyhetsbrevsutseende hade
 * signalerat massutskick, och hela poängen är att svaret ska landa i tråden
 * som mail-AI:n bevakar.
 *
 * Därav också: inga <style>, inga inline-stilar, inga tabeller i själva texten.
 * Bara stycken. Gmail renderar då i mottagarens vanliga brödtext, precis som
 * ett skrivet mejl. `stripHtml` i Apps Script gör textversionen av samma
 * stycken. Av samma skäl är ämnesraden skriven som en människa skriver den:
 * ingen tankstreckskonstruktion, inget säljspråk, bara vad mejlet innehåller.
 *
 * Undantaget är signaturen sist. Den är formgiven, och det är meningen: ett
 * skrivet mejl slutar med en signatur, det är frånvaron av en som ser konstig
 * ut. Gmail lägger inte på sin egen här, eftersom mejlet går via
 * `GmailApp.sendEmail` och inte via compose-fönstret. Signaturen bär redan
 * hälsningsfrasen och namnet, så brödtexten ska inte sluta med en egen.
 *
 * Uppmaningen är att svara på mejlet, inte att klicka på en länk. Svaret går
 * till mail-AI:n som ställer kvalificeringsfrågorna, så brödtexten innehåller
 * medvetet inga länkar alls — uppladdningssidan nämns i ord, inte som länk.
 * De två i signaturen är numret och domänen.
 */

import { SIGNATURE_HTML } from './signature';
import { baraArsbetalning } from '@/lib/arsbetalning';

export const WELCOME_PARAGRAPHS = [
  'Hej,',

  'Kul att du är intresserad av EnklaBokslut.',

  'Jag tänker att jag beskriver lite kort hur EnklaBokslut funkar och om du '
    + 'tycker det låter intressant så kan vi gå in mer på detaljer senare.',

  'Vi får ofta frågan hur vi kan hålla ett så lågt pris och om vi verkligen gör '
    + 'samma sak som traditionella byråer. Det handlar om att vi har fokuserat '
    + 'på just enskilda mindre firmor utan anställda som oftast har relativt få '
    + 'transaktioner och byggt hela vårt system kring det. Vi följer samma regler '
    + 'och gör samma sak men inte på samma sätt.',

  'Tjänsten fungerar så att ni skickar in alla underlag (kvitton, fakturor, '
    + 'kontoutdrag eller annat) via mail eller direkt på vår uppladdningssida. '
    + 'Om vi har frågor på det ni laddat upp så hör vi av oss. När vi sätter ihop '
    + 'bokslutet kan det hända att vi har någon mer fråga men bara kring '
    + 'verksamheten, aldrig om bokföring.',

  'Jag vill att ni ska känna er trygga med att er del i arbetet är att ladda upp '
    + 'underlagen så sköter vi resten. Vi har koll på reglerna så det behöver ni '
    + 'inte ha.',

  'När året är slut gör vi klart bokslutet, momsdeklarationen och '
    + 'inkomstdeklarationen och lämnar in det som ska lämnas in till Skatteverket. '
    + (baraArsbetalning()
      ? 'Alla delar ingår i priset (399 kr per månad – för 2026 finns bara årsbetalning, alltså 4 788 kr för hela året) och vi har inga '
      : 'Alla delar ingår i priset (399 per månad eller 4788 per år) och vi har inga ')
    + '"tillval" som kostar extra.',

  'Har du någon annan fundering?',
];
const PARAGRAPHS = WELCOME_PARAGRAPHS;

/**
 * Första mejlet till Facebook-leads, Eriks egen text (2026-12-05). Bara det här
 * mejlet — hemsidans formulär bygger fortfarande på
 * WELCOME_PARAGRAPHS ovan, och ringlistan har en egen text längre ner.
 */
const FACEBOOK_PARAGRAPHS = [
  'Hej,',

  'Jag såg precis att du svarat på vår annons, kul att du är intresserad:)',

  'Vi startade enklabokslut efter att min kollega jobbat med redovisning för '
    + 'enskilda firmor vid sidan av hans vanliga jobb och inte riktigt förstod '
    + 'varför små firmor skulle betala lika mycket som stora…',

  'Vår tjänst fungerar så att ni skickar in alla underlag (kvitton, fakturor, '
    + 'med mera) via mail eller direkt på vår uppladdningssida. Sedan bokför vi, '
    + 'sammanställer moms och NE-bilaga och skickar in till skatteverket. Vi har '
    + 'också flera funktioner som du kan använda för att underlätta din '
    + 'administration, till exempel bankkoppling och fakturering. Alla delar ingår '
    + 'i priset och vi har inga "tillval" som kostar extra.',

  'För att vara tydlig så följer vi exakt samma regler och gör samma sak men '
    + 'inte på samma sätt!',

  'Kolla gärna in hemsidan för mer info eller svara på mailet och ställ dina '
    + 'frågor här.',

  'Bekräfta gärna att du fått mailet eftersom det ibland hamnar i skräpposten.',
];

export function leadWelcomeEmail(): { subject: string; html: string } {
  const html = FACEBOOK_PARAGRAPHS.map((p) => `<p>${p}</p>`).join('\n') + '\n' + SIGNATURE_HTML;

  return { subject: 'Lite kort om hur EnklaBokslut funkar', html };
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Samma mejl till den som skickat in formuläret på hemsidan. Bara inledningen
 * skiljer: de har redan visat intresse och ofta svarat på våra frågor, så det
 * första de läser ska vara att vi tagit emot det.
 *
 * Har de skrivit något i anteckningsfältet läggs AI:ns svar (anteckning-svar.ts)
 * in efter inledningen. Passar verksamheten inte tjänsten går bara svaret ut,
 * utan presentationen och priset.
 */
export function websiteWelcomeEmail(params: {
  firstName?: string;
  answeredQuestions: boolean;
  /** AI:ns svar på anteckningen, ren text. */
  svar?: string;
  passar?: boolean;
}): { subject: string; html: string } {
  const greeting = params.firstName ? `Hej ${escapeHtml(params.firstName)},` : 'Hej,';
  const opening = params.answeredQuestions
    ? 'Tack för dina svar! Utifrån dem passar EnklaBokslut din verksamhet.'
    : 'Tack för att du hörde av dig!';
  // Ren text från AI:n: tomrad blir nytt stycke, radbrytning blir <br>
  const svar = (params.svar ?? '').trim()
    ? params.svar!.trim().split(/\n\s*\n/).map((s) => escapeHtml(s.trim()).replace(/\n/g, '<br>'))
    : [];

  const stycken = svar.length && params.passar === false
    ? [greeting, ...svar]
    : [greeting, opening, ...svar, ...PARAGRAPHS.slice(2)];

  const html = stycken
    .map((p) => `<p>${p}</p>`)
    .join('\n') + '\n' + SIGNATURE_HTML;

  return { subject: 'Lite kort om hur EnklaBokslut funkar', html };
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

  ...FACEBOOK_PARAGRAPHS.slice(3, 5),

  'Kolla gärna in <a href="https://www.enklabokslut.se/">hemsidan</a> för mer info '
    + 'eller svara på mailet och ställ dina frågor här.',

  'Bekräfta gärna att du fått mailet eftersom det ibland hamnar i skräpposten.',
];

export function ringlistaInfoEmail(): { subject: string; html: string } {
  const html = RINGLISTA_PARAGRAPHS.map((p) => `<p>${p}</p>`).join('\n') + '\n' + SIGNATURE_HTML;

  return { subject: 'Lite kort om hur EnklaBokslut funkar', html };
}
