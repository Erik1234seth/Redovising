import { IMPORTMOMS, egetKonto, omvandFor, utanMoms, type Omvand } from '@regelverk/konton';

/**
 * En transaktion kan delas upp — livsmedel på 6 % och förpackningar på 25 % i
 * samma köp, eller livsmedel på 4000 och diskmedel på 5400. Konteringen anger
 * då en del per konto och sats. Null eller en tom lista betyder att hela
 * beloppet ligger på kontot och satsen i `konto` och `momssats`.
 *
 * Används både på servern och i admin, så inga serverberoenden här.
 */

export interface Momsdel {
  /** Kontot delen bokförs på. Saknas i delar från före uppdelningen — då gäller konteringens konto. */
  konto?: string;
  momssats: number;
  /** Beloppet för delen, inklusive moms. Negativt för returer och pant. */
  belopp: number;
  /** Momsen enligt underlaget, eller null när den inte står där. */
  moms: number | null;
}

const SATSER = [0, 6, 12, 25];

export type { Omvand };

export const OMVAND_NAMN: Record<Omvand, string> = {
  'eu-tjanst': 'tjänst från annat EU-land',
  'eu-vara': 'vara från annat EU-land',
  'utanfor-eu-tjanst': 'tjänst från land utanför EU',
  'sverige-tjanst': 'tjänst i Sverige, omvänd skattskyldighet',
  'sverige-vara': 'vara i Sverige, omvänd skattskyldighet',
  import: 'import av varor',
};

export function tolkaOmvand(v: unknown): Omvand | null {
  return typeof v === 'string' && v in OMVAND_NAMN ? v as Omvand : null;
}

/** Delarna slagna ihop per konto och sats, största beloppet först. Okända satser och tomma delar tas bort. */
export function slaIhopDelar(delar: unknown): Momsdel[] {
  if (!Array.isArray(delar)) return [];
  const per = new Map<string, Momsdel>();
  for (const d of delar as Partial<Momsdel>[]) {
    const sats = Number(d?.momssats);
    const belopp = Number(d?.belopp);
    // En del kan vara negativ — pant för returlådor på 0 % drar av från köpet
    if (!SATSER.includes(sats) || !Number.isFinite(belopp) || belopp === 0) continue;
    const konto = typeof d?.konto === 'string' && d.konto.trim() ? d.konto.trim() : undefined;
    const moms = d?.moms === null || d?.moms === undefined || !Number.isFinite(Number(d.moms)) ? null : Number(d.moms);
    const nyckel = `${konto ?? ''}:${sats}`;
    const fore = per.get(nyckel);
    per.set(nyckel, fore
      ? { ...fore, belopp: fore.belopp + belopp, moms: fore.moms === null || moms === null ? null : fore.moms + moms }
      : { ...(konto ? { konto } : {}), momssats: sats, belopp, moms });
  }
  return [...per.values()].sort((a, b) => Math.abs(b.belopp) - Math.abs(a.belopp));
}

/**
 * Delarna som går att bokföra. Blir det bara en del kvar är det ingen
 * uppdelning, och då gäller konto och momssats som vanligt.
 */
export function rensaMomsdelar(delar: unknown): Momsdel[] | null {
  const ihop = slaIhopDelar(delar);
  return ihop.length < 2 ? null : ihop;
}

const ore = (n: number) => Math.round(n * 100) / 100;

/** Momsen som ingår i ett belopp med satsen. */
export const momsI = (belopp: number, sats: number) => ore((belopp * sats) / (100 + sats));

/** Så många procent av momsen som bokförs, t.ex. 50 när bara halva får dras av. 100 när momsen inte angetts. */
export function avdragsprocent(d: { momssats: number; belopp: number; moms: number | null }): number {
  const hela = momsI(d.belopp, d.momssats);
  // En krona hit eller dit är öresavrundning på underlaget
  if (d.moms === null || !hela || Math.abs(d.moms - hela) <= 1) return 100;
  const procent = (d.moms / hela) * 100;
  const hel = Math.round(procent);
  return ore((hela * hel) / 100) === d.moms ? hel : Math.round(procent * 10) / 10;
}

/** Beloppet på kontot har ingen moms i sig: omvänd moms, importmoms och försäljning utan svensk moms. */
export const utanMomsbelopp = (konto: string, omvand: Omvand | null) => !!omvandFor(konto, omvand) || konto in IMPORTMOMS || utanMoms(konto);

/** Den omvända momsen AI:n angett för en tillgång. Hör den till kontot följer den kontot i stället. */
export const angivenOmvand = (k: { konto: string | null; omvand: Omvand | null } | null): Omvand | null =>
  (k?.konto && !egetKonto(k.konto)?.omvand ? k.omvand : null);

/**
 * En kontering som rader att redigera, en per konto och sats, i underlagets
 * valuta — delarna i konteringen är i kronor.
 */
export function redigerbaraRader(t: {
  belopp: number;
  moms: number | null;
  kronor: { kurs: number } | null;
  kontering: { konto: string | null; momssats: number | null; momsdelar: Momsdel[] | null } | null;
}): (Momsdel & { konto: string })[] {
  const k = t.kontering;
  const kurs = t.kronor?.kurs || 1;
  if (k?.momsdelar?.length) {
    return k.momsdelar.map((d) => ({
      konto: d.konto ?? k.konto ?? '', momssats: d.momssats, belopp: ore(d.belopp / kurs), moms: d.moms === null ? null : ore(d.moms / kurs),
    }));
  }
  return [{ konto: k?.konto ?? '', momssats: Number(k?.momssats) || 0, belopp: Number(t.belopp), moms: Number(t.moms) || null }];
}

/** Fler än ett konto bland delarna. */
function flerKonton(delar: Momsdel[]): boolean {
  return new Set(delar.map((d) => d.konto ?? '')).size > 1;
}

/**
 * "6 %", "25 % + 6 %" eller, när delarna har olika konton, "4000 6 % + 5400 25 %".
 * Vid omvänd skattskyldighet "omvänd 25 % (tjänst från annat EU-land)".
 */
export function momsText(momssats: number | null, delar: Momsdel[] | null | undefined, omvand?: Omvand | null): string {
  const satser = !delar?.length
    ? `${momssats ?? 0} %`
    : delar.map((d) => `${flerKonton(delar) && d.konto ? `${d.konto} ` : ''}${d.momssats} %`).join(' + ');
  return omvand ? `omvänd ${satser} (${OMVAND_NAMN[omvand]})` : satser;
}

/**
 * Samma uppdelning i två konteringar: samma konton och satser och, vid
 * uppdelning, samma belopp per del — och samma sorts omvänd skattskyldighet.
 */
export function sammaMoms(
  a: { momssats: number | null; momsdelar?: Momsdel[] | null; omvand?: Omvand | null },
  b: { momssats: number | null; momsdelar?: Momsdel[] | null; omvand?: Omvand | null },
): boolean {
  if ((a.omvand ?? null) !== (b.omvand ?? null)) return false;
  const nyckel = (k: typeof a) => k.momsdelar?.length
    ? k.momsdelar.map((d) => `${d.konto ?? ''}:${d.momssats}:${Math.round(d.belopp)}`).sort().join('|')
    : String(Number(k.momssats ?? 0));
  return nyckel(a) === nyckel(b);
}
