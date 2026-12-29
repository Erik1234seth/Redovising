import type { SieIb } from '@/lib/sie/ingaende-balans';
import { B_FALT, ibFranSaldon, type BKod, type NeManuellt } from './ne';
import { forraNeFor, ibFranNe, type ForraNe, type SparadNe } from './forra-aret';

/**
 * Det som följer med in i ett bokslut från året före: ingående balans,
 * underskottet (R24) och avdraget för egenavgifter som återförs (R40).
 *
 * Förra årets NE-bilaga går före SIE-filen, som kan vara exporterad innan
 * bokslutet var klart. Det byrån fyllt i för hand går före båda, ruta för ruta.
 * NE-panelen, bokslutsfrågorna och tabellen bokslut räknar alla här.
 */

export type IbKalla = 'ne' | 'sie' | 'manuell';

export interface Ingaende {
  /** Ur NE-bilagan eller SIE-filen, utan det ifyllda. */
  auto: Partial<Record<BKod, number>>;
  /** Balansen som gäller. */
  ib: Partial<Record<BKod, number>>;
  /** manuell = helt eller delvis ifylld för hand. Null när det inte finns någon ingående balans. */
  kalla: IbKalla | null;
  /** Ur NE-bilagan, utan det ifyllda. */
  skattAuto: { r24?: number; r40?: number };
  forra: { ne: ForraNe | null; varningar: string[] };
  /** Rutor där bilagan och SIE-filen skiljer sig. */
  skiljer: string[];
}

export function ingaendeFor(ar: number, { manuellt, forraNe, sie, orgNr }: {
  manuellt: NeManuellt; forraNe: SparadNe | null | undefined; sie: Pick<SieIb, 'saldon'> | null | undefined; orgNr: string | null | undefined;
}): Ingaende {
  const forra = forraNeFor(forraNe, ar, orgNr);
  const ibNe = forra.ne ? ibFranNe(forra.ne) : null;
  const ibSie = sie ? ibFranSaldon(sie.saldon) : null;
  const auto = ibNe ?? ibSie ?? {};
  const ifyllt = Object.keys(manuellt.ib ?? {}).length > 0;
  return {
    auto,
    ib: { ...auto, ...manuellt.ib },
    kalla: ifyllt ? 'manuell' : ibNe ? 'ne' : ibSie ? 'sie' : null,
    skattAuto: forra.ne ? { r24: Math.abs(forra.ne.rutor.R48 ?? 0), r40: Math.abs(forra.ne.rutor.R43 ?? 0) } : {},
    forra,
    skiljer: ibNe && ibSie ? B_FALT.filter((f) => Math.abs((ibNe[f.kod] ?? 0) - (ibSie[f.kod] ?? 0)) > 2).map((f) => f.rad) : [],
  };
}
