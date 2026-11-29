import { arVarAdress } from './var-fil';
import { isSieFile } from '@/lib/sie/parse';
import { arEml, arZip } from './filtyp';

/**
 * Sorteringen av kundens filer: underlag för bokföringen, eller arkivet
 * (sortering 'ovrigt') med det som är bra att ha men inte ska konteras.
 *
 * Allt läses av Flöde först, och det som Flöde säger inte är en affär går till
 * arkivet (@/lib/kontering/omgang/skriv). Här, när filen kommer in, sorteras
 * bara det som inte är kundens underlag alls:
 *   - filer vi själva skickat (kopior av sådant kunden redan har)
 *   - behållare (zip, mejl) — innehållet blir egna underlag och läses av Flöde
 * SIE-filer märks som underlag; de tolkas med kod.
 *
 * Filer som AI:n inte kan läsa sorteras inte bort — de syns i Granska i Flöde,
 * där byrån avgör vad de är.
 *
 * `bokforing_underlag.sortering` är 'underlag', 'ovrigt' eller null (inte
 * sorterad än — visas bland underlagen tills Flöde läst den).
 */

export type Sortering = 'underlag' | 'ovrigt';

/** Orsaken när byrån flyttat filen själv. Den gäller före AI:ns bedömning. */
export const FLYTTAD_FOR_HAND = 'Flyttad för hand';

export function sorteraEfterRegler(fileName: string, mimeType: string | null, senderEmail: string | null):
  { sortering: Sortering; sortering_orsak: string } | null {
  if (arVarAdress(senderEmail)) return { sortering: 'ovrigt', sortering_orsak: 'Skickad av oss' };
  if (isSieFile(fileName)) return { sortering: 'underlag', sortering_orsak: 'SIE-fil' };
  // Originalet sparas i arkivet; filerna i det blir egna underlag (zip.ts)
  if (arZip(fileName, mimeType)) return { sortering: 'ovrigt', sortering_orsak: 'Zip-arkiv — filerna i det ligger bland underlagen' };
  if (arEml(fileName, mimeType)) return { sortering: 'ovrigt', sortering_orsak: 'Mejl — bilagorna och texten ligger bland underlagen' };
  return null;
}

/** Kolumnerna att skriva när filen sparas. Tomt när AI-avläsningen får sortera. */
export function sorteringVidUppladdning(fileName: string, mimeType: string | null, senderEmail: string | null) {
  const regel = sorteraEfterRegler(fileName, mimeType, senderEmail);
  return regel ? { ...regel, sortering_at: new Date().toISOString() } : {};
}
