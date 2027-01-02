import { periodDatum } from './moms/eskd';
import type { SieIb } from './sie/ingaende-balans';

/**
 * Huvudbokens beräkningar: ingående balans, resultaträkning och balansräkning
 * ur verifikationerna. Används av byråns rapporter (admin/_huvudbok och
 * admin/_rapporter) och av kundens rapporter i portalen (./rapporter), så att
 * båda alltid visar samma siffror. Inga serverberoenden här.
 */

/** Det av en verifikation som beräkningarna läser. */
interface Ver {
  datum: string;
  balanserad: boolean;
  transaktioner: { konto: string; kontonamn: string; belopp: number; borttagen: boolean; tillagd: boolean }[];
}

const kr = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface Period { id: string; namn: string; fran: string; tom: string }

// Som i verifikationslistan: borttagna rader gäller inte, och en rad
// "tillagd i efterhand" (#RTRANS) följs av samma rad som vanlig rad
export const giltiga = <T extends { borttagen: boolean; tillagd: boolean }>(v: { transaktioner: T[] }): T[] => v.transaktioner.filter((t) => !t.borttagen && !t.tillagd);
const arBalanskonto = (k: string) => /^[12]\d{3}$/.test(k);
const arResultatkonto = (k: string) => /^[3-8]\d{3}$/.test(k);
const ore = (n: number) => Math.round(n * 100) / 100;

/** Räkenskapsåren som har verifikationer, nyast först. */
export function perioder(verifikationer: Ver[], startAr: number | null, forlangt: boolean): Period[] {
  const ar = [...new Set(verifikationer.map((v) => Number(v.datum.slice(0, 4))).filter((y) => y > 1900))].sort();
  const ut: Period[] = [];
  for (const y of ar) {
    if (forlangt && startAr && (y === startAr || y === startAr + 1)) {
      if (!ut.some((p) => p.id === `${startAr}`)) {
        ut.push({ id: `${startAr}`, namn: `${startAr}–${startAr + 1} (förlängt)`, fran: `${startAr}-01-01`, tom: `${startAr + 1}-12-31` });
      }
      continue;
    }
    ut.push({ id: `${y}`, namn: `${y}`, fran: `${y}-01-01`, tom: `${y}-12-31` });
  }
  return ut.reverse();
}

/** Hela året, och kvartal och månader i det — ett förlängt år har fler. */
export function delar(p: Period): Period[] {
  const ut: Period[] = [{ id: 'ar', namn: 'Hela räkenskapsåret', fran: p.fran, tom: p.tom }];
  const kvartal: Period[] = [];
  const manader: Period[] = [];
  const MANAD = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  for (let ar = Number(p.fran.slice(0, 4)); ar <= Number(p.tom.slice(0, 4)); ar++) {
    for (let q = 1; q <= 4; q++) kvartal.push({ id: `${ar}-K${q}`, namn: `Kvartal ${q} ${ar}`, ...periodDatum(ar, 'kvartal', q) });
    for (let m = 1; m <= 12; m++) manader.push({ id: `${ar}-${m}`, namn: `${MANAD[m - 1]} ${ar}`, ...periodDatum(ar, 'månad', m) });
  }
  const inom = (d: Period) => d.fran >= p.fran && d.tom <= p.tom;
  return [...ut, ...kvartal.filter(inom), ...manader.filter(inom)];
}

/** Ingående balanser för perioden, och var de kommer ifrån. */
export function ingaendeBalans(verifikationer: Ver[], sieIb: Record<string, SieIb>, p: Period): { saldon: Map<string, number>; kalla: string } {
  const ibs = Object.values(sieIb).filter((ib) => /^\d{4}-\d{2}-\d{2}$/.test(ib.start)).sort((a, b) => a.start.localeCompare(b.start));
  // En IB som börjar i perioden är periodens egen
  const egen = ibs.find((ib) => ib.start >= p.fran && ib.start <= p.tom);
  const balans = (saldon: Record<string, number>) =>
    new Map(Object.entries(saldon).filter(([k]) => arBalanskonto(k)).map(([k, b]) => [k, ore(b)] as [string, number]));
  if (egen) return { saldon: balans(egen.saldon), kalla: `Ingående balans från ${egen.fil}` };

  const bas = [...ibs].reverse().find((ib) => ib.start < p.fran);
  const saldon = bas ? balans(bas.saldon) : new Map<string, number>();
  const fran = bas?.start ?? '';
  let resultat = 0;
  let bokfort = false;
  for (const v of verifikationer) {
    if (v.datum < fran || v.datum >= p.fran) continue;
    for (const t of giltiga(v)) {
      bokfort = true;
      // Privata konton och resultatet stängs mot eget kapital vid årsskiftet
      if (arResultatkonto(t.konto) || /^201[1-9]$/.test(t.konto)) resultat += t.belopp;
      else if (arBalanskonto(t.konto)) saldon.set(t.konto, ore((saldon.get(t.konto) ?? 0) + t.belopp));
    }
  }
  if (resultat) saldon.set('2010', ore((saldon.get('2010') ?? 0) + resultat));
  for (const [k, b] of saldon) if (Math.abs(b) < 0.005) saldon.delete(k);
  const kalla = bas
    ? `Ingående balans uträknad från ${bas.fil} (${bas.start}) och bokföringen sedan dess`
    : bokfort ? 'Ingående balans uträknad ur tidigare års bokföring' : 'Ingen ingående balans — inga tidigare år finns';
  return { saldon, kalla };
}

interface Grupp { namn: string; fran: number; tom: number }
interface SektionDef { rubrik: string; grupper: Grupp[]; /** Delsumman efter sektionen, räknad över alla sektioner hittills. */ summa?: string }

const RR: SektionDef[] = [
  { rubrik: 'Rörelsens intäkter', grupper: [
    { namn: 'Nettoomsättning', fran: 3000, tom: 3799 },
    { namn: 'Övriga rörelseintäkter', fran: 3800, tom: 3999 },
  ] },
  { rubrik: 'Rörelsens kostnader', summa: 'Rörelseresultat', grupper: [
    { namn: 'Varor, material och tjänster', fran: 4000, tom: 4999 },
    { namn: 'Övriga externa kostnader', fran: 5000, tom: 6999 },
    { namn: 'Personalkostnader', fran: 7000, tom: 7699 },
    { namn: 'Av- och nedskrivningar', fran: 7700, tom: 7899 },
    { namn: 'Övriga rörelsekostnader', fran: 7900, tom: 7999 },
  ] },
  { rubrik: 'Finansiella poster', summa: 'Resultat efter finansiella poster', grupper: [
    { namn: 'Finansiella intäkter och kostnader', fran: 8000, tom: 8799 },
  ] },
  { rubrik: 'Bokslutsdispositioner och skatt', summa: 'Årets resultat', grupper: [
    { namn: 'Bokslutsdispositioner', fran: 8800, tom: 8899 },
    { namn: 'Skatter', fran: 8900, tom: 8989 },
  ] },
];

const TILLGANGAR: SektionDef[] = [
  { rubrik: 'Anläggningstillgångar', grupper: [
    { namn: 'Immateriella anläggningstillgångar', fran: 1000, tom: 1099 },
    { namn: 'Byggnader och mark', fran: 1100, tom: 1199 },
    { namn: 'Maskiner och inventarier', fran: 1200, tom: 1299 },
    { namn: 'Finansiella anläggningstillgångar', fran: 1300, tom: 1399 },
  ] },
  { rubrik: 'Omsättningstillgångar', summa: 'Summa tillgångar', grupper: [
    { namn: 'Varulager', fran: 1400, tom: 1499 },
    { namn: 'Kundfordringar', fran: 1500, tom: 1599 },
    { namn: 'Övriga fordringar', fran: 1600, tom: 1699 },
    { namn: 'Förutbetalda kostnader och upplupna intäkter', fran: 1700, tom: 1799 },
    { namn: 'Kortfristiga placeringar', fran: 1800, tom: 1899 },
    { namn: 'Kassa och bank', fran: 1900, tom: 1999 },
  ] },
];

const SKULDER: SektionDef[] = [
  { rubrik: 'Eget kapital', grupper: [{ namn: 'Eget kapital', fran: 2000, tom: 2099 }] },
  { rubrik: 'Obeskattade reserver och avsättningar', grupper: [
    { namn: 'Obeskattade reserver', fran: 2100, tom: 2199 },
    { namn: 'Avsättningar', fran: 2200, tom: 2299 },
  ] },
  { rubrik: 'Långfristiga skulder', grupper: [{ namn: 'Långfristiga skulder', fran: 2300, tom: 2399 }] },
  { rubrik: 'Kortfristiga skulder', summa: 'Summa eget kapital och skulder', grupper: [
    { namn: 'Leverantörsskulder och skulder till kreditinstitut', fran: 2400, tom: 2499 },
    { namn: 'Skatteskulder', fran: 2500, tom: 2599 },
    { namn: 'Moms', fran: 2600, tom: 2699 },
    { namn: 'Personalens skatter och avgifter', fran: 2700, tom: 2799 },
    { namn: 'Övriga kortfristiga skulder', fran: 2800, tom: 2899 },
    { namn: 'Upplupna kostnader och förutbetalda intäkter', fran: 2900, tom: 2999 },
  ] },
];

export interface Rad { konto: string; namn: string; v: number[] }
export interface GruppRad { namn: string; konton: Rad[]; v: number[] }
export interface Sektion { rubrik: string; grupper: GruppRad[]; v: number[]; summa?: { namn: string; v: number[] } }

const plus = (a: number[], b: number[]) => a.map((x, i) => ore(x + (b[i] ?? 0)));
const noll = (n: number) => Array<number>(n).fill(0);

/** Sektionerna med de konton som har något, och delsummorna efter dem. */
function bygg(defs: SektionDef[], konton: string[], varde: (konto: string) => number[], namn: Map<string, string>, bredd: number): Sektion[] {
  let hittills = noll(bredd);
  return defs.map((d) => {
    const grupper = d.grupper.map((g) => {
      const rader = konton
        .filter((k) => Number(k) >= g.fran && Number(k) <= g.tom)
        .map((k) => ({ konto: k, namn: namn.get(k) ?? '', v: varde(k) }))
        .filter((r) => r.v.some((x) => Math.abs(x) >= 0.005));
      return { namn: g.namn, konton: rader, v: rader.reduce((s, r) => plus(s, r.v), noll(bredd)) };
    }).filter((g) => g.konton.length);
    const v = grupper.reduce((s, g) => plus(s, g.v), noll(bredd));
    hittills = plus(hittills, v);
    return { rubrik: d.rubrik, grupper, v, summa: d.summa ? { namn: d.summa, v: hittills } : undefined };
  });
}

/** Resultat- och balansräkningen för en del av ett räkenskapsår. */
export function raknaRakningar(verifikationer: Ver[], sieIb: Record<string, SieIb>, ar: Period, del: Period) {
  const helaAret = del.id === 'ar';
  const { saldon: ib, kalla } = ingaendeBalans(verifikationer, sieIb, ar);
  const namn = new Map<string, string>();
  for (const v of verifikationer) for (const t of v.transaktioner) if (t.kontonamn && !namn.has(t.konto)) namn.set(t.konto, t.kontonamn);

  // Rörelserna i perioden, och från årets början till periodens slut
  const perioden = new Map<string, number>();
  const hittills = new Map<string, number>();
  const lagg = (m: Map<string, number>, k: string, b: number) => m.set(k, (m.get(k) ?? 0) + b);
  const varningar: string[] = [];
  let obalanserade = 0;
  const utanforBas = new Set<string>();
  for (const v of verifikationer) {
    if (!v.datum || v.datum < ar.fran || v.datum > del.tom) continue;
    if (!v.balanserad) obalanserade++;
    for (const t of giltiga(v)) {
      if (!/^[1-8]\d{3}$/.test(t.konto)) utanforBas.add(t.konto);
      lagg(hittills, t.konto, t.belopp);
      if (v.datum >= del.fran) lagg(perioden, t.konto, t.belopp);
    }
  }
  if (obalanserade) varningar.push(`${obalanserade} ${obalanserade === 1 ? 'verifikation går' : 'verifikationer går'} inte jämnt ut — då går inte heller balansräkningen ihop`);
  if (utanforBas.size) varningar.push(`Konton utanför BAS 1000–8999 kommer inte med: ${[...utanforBas].sort().join(', ')}`);
  const odaterade = verifikationer.filter((v) => !v.datum).length;
  if (odaterade) varningar.push(`${odaterade} ${odaterade === 1 ? 'verifikation saknar' : 'verifikationer saknar'} datum och kommer inte med`);

  const alla = [...new Set([...ib.keys(), ...hittills.keys()])].sort();
  const g = (m: Map<string, number>, k: string) => ore(m.get(k) ?? 0);

  // Resultaträkningen med intäkter positiva och kostnader negativa
  const rr = bygg(RR, alla, (k) => helaAret ? [-g(hittills, k)] : [-g(perioden, k), -g(hittills, k)], namn, helaAret ? 1 : 2);

  // Allt på 3000–8999, även 899x: före bokslutet är det årets resultat,
  // efter bokslutet är det noll och resultatet står på eget kapital
  const resultat = ore(-alla.filter((k) => /^[3-8]\d{3}$/.test(k)).reduce((s, k) => s + g(hittills, k), 0));
  const tillgangar = bygg(TILLGANGAR, alla, (k) => {
    const i = g(ib, k); const f = g(hittills, k);
    return [i, f, ore(i + f)];
  }, namn, 3);
  const skulder = bygg(SKULDER, alla, (k) => {
    const i = -g(ib, k); const f = -g(hittills, k);
    return [i, f, ore(i + f)];
  }, namn, 3);
  // Årets resultat hör till eget kapital tills bokslutet fört över det
  if (resultat) {
    const ek = skulder[0];
    const rad = { konto: '', namn: 'Årets resultat (beräknat)', v: [0, resultat, resultat] };
    if (ek.grupper.length) ek.grupper[0].konton.push(rad);
    else ek.grupper.push({ namn: 'Eget kapital', konton: [rad], v: noll(3) });
    ek.grupper[0].v = plus(ek.grupper[0].v, rad.v);
    ek.v = plus(ek.v, rad.v);
    for (const s of skulder) if (s.summa) s.summa.v = plus(s.summa.v, rad.v);
  }
  const summaT = tillgangar.find((s) => s.summa)?.summa?.v[2] ?? 0;
  const summaS = skulder.find((s) => s.summa)?.summa?.v[2] ?? 0;
  const differens = ore(summaT - summaS);
  // En ingående balans som inte går jämnt ut följer med till utgående balans
  const ibDifferens = ore([...ib.values()].reduce((s, b) => s + b, 0));
  if (ibDifferens) varningar.push(`Den ingående balansen går inte jämnt ut, den skiljer ${kr.format(ibDifferens)} kr. Oftast har förra årets resultat inte förts över till eget kapital.`);

  return { kalla, rr, tillgangar, skulder, differens, ibDifferens, varningar, helaAret };
}
