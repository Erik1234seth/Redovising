import { FORETAGSKONTO, PRIVAT_IN, PRIVAT_UT } from '@regelverk/konton';
import type { Betalsatt } from '@/lib/admin-types';

export type { Betalsatt };

/**
 * `profiles.har_foretagskonto` har två generationer av värden: först ja/nej
 * ("har du företagskonto?"), numera vilket konto som används. Båda finns kvar.
 */
export function tolkaBetalsatt(v: string | null | undefined): Betalsatt | null {
  if (v === 'foretagskonto' || v === 'ja') return 'foretagskonto';
  if (v === 'privatkonto' || v === 'nej') return 'privatkonto';
  if (v === 'bada') return 'bada';
  return null;
}

/**
 * Vägen en enskild affär betalades, när den skiljer sig från kundens vanliga:
 * AI:ns antagande eller kundens svar. Står i `uppgifter.betalt_via`. Till
 * skillnad från ett eget betalkonto (motkonto) väntar en faktura fortfarande
 * på sin betaldag (./kontantfaktura). Visar banken betalningen gäller den
 * (@/lib/transaktioner/dubbletter).
 */
export type Betalvag = 'foretag' | 'privat';
type Uppgifter = Record<string, unknown> | null;

/** Kundens betalsätt för just den här affären. */
export function betalsattFor(t: { uppgifter: Uppgifter }, betalsatt: Betalsatt): Betalsatt {
  const via = t.uppgifter?.betalt_via;
  return via === 'privat' ? 'privatkonto' : via === 'foretag' ? 'foretagskonto' : betalsatt;
}

/** Vägen ett betalkonto står för, null för de andra betalkontona. */
export const betalvag = (konto: string): Betalvag | null =>
  (konto === FORETAGSKONTO ? 'foretag' : konto === PRIVAT_IN || konto === PRIVAT_UT ? 'privat' : null);

/** Uppgifterna med betalvägen. Den sparas bara när den skiljer sig från kundens vanliga. */
export function medBetalvag(uppgifter: Uppgifter, betalsatt: Betalsatt, via: Betalvag | null): Uppgifter {
  if (!via) return uppgifter;
  const { betalt_via: _, ...rest } = uppgifter ?? {};
  return betalsatt === (via === 'privat' ? 'privatkonto' : 'foretagskonto') ? rest : { ...rest, betalt_via: via };
}
