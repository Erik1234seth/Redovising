import { BAS_MAPPNING } from './bas-mappning';

/** Ett konto som bytts vid SIE-importen, och hur många rader i filen det gällde. */
export interface KontoByte {
  fran: string;
  till: string;
  namn: string;
  rader: number;
}

/**
 * Kontot i Enkla Boksluts K1-kontoplan för ett BAS-konto ur en SIE-fil.
 * Konton utan automatisk motsvarighet (null) behåller sitt nummer.
 */
export function mappaKonto(konto: string): { konto: string; namn: string } | null {
  return BAS_MAPPNING[konto.trim()] ?? null;
}
