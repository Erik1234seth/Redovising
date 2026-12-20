/**
 * Uppföljningen till nya leads som inte svarat eller skapat konto, mellan det
 * första mejlet och påminnelsen efter 14 dagar (lead-reminder.ts). Byggd
 * 2026-12-19: förut hände ingenting alls på två veckor.
 *
 *   dag 1   SMS   har du hunnit kika? + länken
 *   dag 3   mejl  hur man kommer igång, steg för steg + knappen
 *   dag 7   mejl  kort, med en väg ut + knappen
 *   dag 14  mejl + SMS  "Är det fortfarande aktuellt?" (lead-reminder.ts)
 *
 * Allt stoppas så fort personen svarat, bokat eller skapat konto — se
 * runLeadReminders. Samma form som det första mejlet och av samma skäl: från
 * Eriks Gmail, ser ut som ett skrivet mejl, och enda formgivna är knappen och
 * signaturen. Inga löften om att vi hör av oss.
 */

import { SIGNATURE_HTML } from './signature';
import { signupUrl } from '@/lib/signupUrl';
import { baraArsbetalning } from '@/lib/arsbetalning';

export const UPPFOLJNING_SMS_KIND = 'lead_uppfoljning_1';
export const UPPFOLJNING_3_KIND = 'lead_uppfoljning_3';
export const UPPFOLJNING_7_KIND = 'lead_uppfoljning_7';

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function link(email: string): string {
  return signupUrl(baraArsbetalning() ? 'yearly' : null, { email });
}

function knapp(href: string): string {
  return (
    '<p style="margin:22px 0;">'
    + `<a href="${escapeHtml(href)}" style="display:inline-block; background-color:#0a233d; color:#ffffff; `
    + 'font-weight:700; font-size:16px; text-decoration:none; padding:14px 28px; border-radius:8px;">'
    + 'Skapa ditt konto</a></p>'
  );
}

function bygg(stycken: string[]): string {
  return stycken.map((p) => (p.startsWith('<p') ? p : `<p>${p}</p>`)).join('\n') + '\n' + SIGNATURE_HTML;
}

/**
 * Dag 1, SMS. Kort, och med länken: den som inte öppnat mejlet ska ändå kunna
 * komma vidare. Ryms på två segment.
 */
export function uppfoljningSms(): string {
  return (
    'Hej! Erik på EnklaBokslut här. Har du hunnit kika på mejlet jag skickade? ' +
    'Vill du komma igång skapar du ditt konto här: ' +
    signupUrl(baraArsbetalning() ? 'yearly' : null) +
    '\n\nFrågor? Svara bara på det här sms:et.'
  );
}

/** Dag 3: hur det går till när man kommer igång — det folk oftast undrar. */
export function uppfoljning3Email(email: string): { subject: string; html: string } {
  const betalning = baraArsbetalning()
    ? 'Du betalar inget när du skapar kontot. Fakturan för året kommer först efter att bokslut och firmans deklaration är inlämnade.'
    : 'Du betalar inget när du skapar kontot, och det finns ingen bindningstid.';

  return {
    subject: 'Så kommer du igång',
    html: bygg([
      'Hej,',
      'Jag tänkte berätta hur det går till när man kommer igång, eftersom det är det många undrar över.',
      '1. Du skapar ett konto. Det tar en minut.<br>'
        + '2. Du lägger till oss som ombud hos Skatteverket, så att vi kan lämna in åt dig. Vi visar hur, steg för steg.<br>'
        + '3. Du mejlar in kvitton och fakturor när det passar dig, eller laddar upp dem i appen.',
      'Sedan sköter vi resten: bokföringen, momsen, bokslutet och deklarationen.',
      betalning,
      knapp(link(email)),
      'Har du frågor är det bara att svara på det här mejlet.',
    ]),
  };
}

/** Dag 7: kort, med en lika enkel väg ut som in. */
export function uppfoljning7Email(email: string): { subject: string; html: string } {
  return {
    subject: 'Ska vi ta hand om bokföringen åt dig?',
    html: bygg([
      'Hej,',
      'Jag ville bara höra om du fortfarande funderar på EnklaBokslut. Vi tar hand om allt '
        + 'från första kvittot till deklarationen hos Skatteverket, för 399 kr i månaden.',
      'Vill du köra skapar du kontot här:',
      knapp(link(email)),
      'Och är det inte aktuellt är det helt okej. Svara bara "nej tack" så hör jag inte av mig mer.',
    ]),
  };
}
