/**
 * Filer vi själva skickat till kunden, till exempel en Excel-fil där kunden
 * ska markera privata rader i kontoutdraget.
 *
 * De ligger bland kundens underlag så att AI:n ser vad kunden svarar på, men
 * de är inga underlag: innehållet är en kopia av något kunden redan skickat.
 * De läses därför aldrig ut till transaktioner och konteras aldrig — då
 * skulle samma rader bokföras två gånger.
 */

export function arVarAdress(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase().endsWith('@enklabokslut.se');
}
