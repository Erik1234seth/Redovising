/**
 * Dublettbedömningen per transaktion (`transaktioner.dublettkoll`). Skrivs av
 * Flöde (@/lib/kontering/omgang) när en transaktion kan vara samma affär som
 * en annan.
 */

export type Dublettstatus = 'unik' | 'tveksam' | 'dublett';

export interface Dublettkoll {
  status: Dublettstatus;
  /** Transaktionen den liknar. Null när den är unik. */
  av: string | null;
  /** Filen den andra transaktionen kom från, för visningen. */
  avFil: string | null;
  motivering: string;
  modell: string;
}
