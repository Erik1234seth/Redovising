import type { Bokforingsar, Verifikation } from './bokforingsar';
import { giltiga, raknaRakningar, type Period, type Sektion } from './huvudbok';
import { RUTNAMN, type Ruta } from './moms/eskd';
import { momsForPeriod } from './moms/period';

/**
 * Kundens rapporter i portalen. Varje rapport blir en tabell som både sidan
 * (app/rapporter) och PDF:en (./pdf) ritar, så att de alltid visar samma sak.
 * Beräkningarna är byråns: ./huvudbok och ./moms/period.
 */

export type RapportId = 'resultat' | 'balans' | 'moms' | 'huvudbok' | 'verifikationer' | 'ne';

export interface Tabellrad {
  id: string;
  slag: 'rubrik' | 'rad' | 'summa';
  /** Konto, ruta, verifikationsnummer eller NE-rad. */
  kod?: string;
  namn: string;
  /** Ett värde per kolumn efter den första. */
  v: (number | string)[];
  /** Raderna som visas när man trycker på raden. */
  under?: Tabellrad[];
}
export interface Rapporttabell {
  kolumner: string[];
  rader: Tabellrad[];
  /** Belopp med ören i stället för hela kronor. */
  oren?: boolean;
  /** Raderna under ska med i PDF:en. */
  underIPdf?: boolean;
  noter: string[];
}

const ore = (n: number) => Math.round(n * 100) / 100;
const arNamn = (ar: Period) => ar.namn.replace(' (förlängt)', '');

/** Sektionens konton, med en summa när de är fler än ett. */
function sektion(s: Sektion, namnFor: (konto: string, namn: string) => string): Tabellrad[] {
  const konton = s.grupper.flatMap((g) => g.konton);
  if (!konton.length) return [];
  return [
    { id: s.rubrik, slag: 'rubrik', namn: s.rubrik, v: [] },
    ...konton.map((k): Tabellrad => ({ id: `${s.rubrik}|${k.konto}`, slag: 'rad', kod: k.konto, namn: k.konto ? namnFor(k.konto, k.namn) : 'Årets resultat', v: k.v })),
    ...(konton.length > 1 ? [{ id: `${s.rubrik}|summa`, slag: 'summa' as const, namn: `Summa ${s.rubrik.toLowerCase()}`, v: s.v }] : []),
  ];
}

export function byggRapport(id: RapportId, data: Bokforingsar, del: Period): Rapporttabell {
  const ar = data.ar!;
  const namnFor = (konto: string, namn: string) => namn || data.kontonamn[konto] || `Konto ${konto}`;
  if (id === 'verifikationer') return verifikationslista(data.verifikationer, del, namnFor);
  if (id === 'huvudbok') return huvudbok(data, ar, del, namnFor);
  if (id === 'moms') return momsrapport(data.verifikationer, del);
  if (id === 'ne') return neBilaga(data);

  // Den ingående balansen är redan uträknad för året, så den läggs in som årets egen
  const r = raknaRakningar(data.verifikationer, { [ar.id]: { fil: '', start: ar.fran, saldon: data.ingaende } }, ar, del);
  if (id === 'resultat') {
    const sista = r.rr.reduce((n, s, i) => (s.grupper.length ? i : n), -1);
    const rader = r.rr.flatMap((s, i): Tabellrad[] => [
      ...sektion(s, namnFor),
      // Delsumman före den sista sektionen; efter den är delsumman årets resultat
      ...(s.summa && i < sista ? [{ id: s.summa.namn, slag: 'summa' as const, namn: s.summa.namn, v: s.summa.v }] : []),
    ]);
    const slut = r.rr[r.rr.length - 1].summa!;
    if (rader.length) rader.push({ id: 'slut', slag: 'summa', namn: 'Årets resultat', v: slut.v });
    return { kolumner: r.helaAret ? [arNamn(ar)] : ['Perioden', 'Året hittills'], rader, noter: [] };
  }

  // En ensam sektion har samma summa som slutsumman direkt under
  const sida = (s: Sektion[]) => {
    const ensam = s.filter((x) => x.grupper.length).length === 1;
    return s.flatMap((x) => sektion(x, namnFor)).filter((x) => !ensam || x.slag !== 'summa');
  };
  const slutsumma = (s: Sektion[]): Tabellrad[] => {
    const summa = s.find((x) => x.summa)!.summa!;
    return s.some((x) => x.grupper.length) ? [{ id: summa.namn, slag: 'summa', namn: summa.namn, v: summa.v }] : [];
  };
  const rader = [
    ...sida(r.tillgangar), ...slutsumma(r.tillgangar),
    ...sida(r.skulder), ...slutsumma(r.skulder),
  ];
  const noter: string[] = [];
  if (Math.abs(r.differens) >= 0.5) noter.push(`Tillgångarna och skulderna skiljer ${fmtKr(Math.abs(r.differens))}. Det brukar bero på att siffrorna från förra året inte är helt klara.`);
  if (rader.some((x) => x.kod?.startsWith('19') && Number(x.v[2]) < 0)) noter.push('Banken kan visa minus om vi inte har saldot från årets början. Det rättas i bokslutet.');
  return { kolumner: ['Ingående', 'Förändring', 'Utgående'], rader, noter };
}

function momsrapport(verifikationer: Verifikation[], del: Period): Rapporttabell {
  const { rutor } = momsForPeriod(verifikationer, del.fran, del.tom);
  const rader = (Object.keys(rutor) as Ruta[]).filter((r) => r !== '49').sort()
    .map((r): Tabellrad => ({ id: r, slag: 'rad', kod: r, namn: RUTNAMN[r], v: [rutor[r] ?? 0] }));
  const netto = rutor['49'] ?? 0;
  if (rader.length) rader.push({ id: '49', slag: 'summa', kod: '49', namn: netto < 0 ? 'Moms att få tillbaka' : 'Moms att betala', v: [Math.abs(netto)] });
  return { kolumner: ['Belopp'], rader, noter: rader.length ? ['Momsen är räknad på det vi bokfört hittills. Den kan ändras tills deklarationen är inlämnad.'] : [] };
}

function huvudbok(data: Bokforingsar, ar: Period, del: Period, namnFor: (konto: string, namn: string) => string): Rapporttabell {
  const konton = new Map<string, { namn: string; ingaende: number; rader: { v: Verifikation; belopp: number }[] }>();
  const konto = (k: string) => {
    let x = konton.get(k);
    if (!x) konton.set(k, x = { namn: '', ingaende: 0, rader: [] });
    return x;
  };
  for (const [k, b] of Object.entries(data.ingaende)) konto(k).ingaende = b;
  for (const v of data.verifikationer) {
    if (v.datum < ar.fran || v.datum > del.tom) continue;
    for (const t of giltiga(v)) {
      const x = konto(t.konto);
      x.namn ||= t.kontonamn;
      if (v.datum < del.fran) x.ingaende += t.belopp;
      else x.rader.push({ v, belopp: t.belopp });
    }
  }
  const rader = [...konton].sort(([a], [b]) => a.localeCompare(b)).flatMap(([k, x]): Tabellrad[] => {
    if (Math.abs(x.ingaende) < 0.005 && !x.rader.length) return [];
    let saldo = x.ingaende;
    const under = x.rader.map(({ v, belopp }, i): Tabellrad => {
      saldo += belopp;
      return { id: `${k}|${i}`, slag: 'rad', kod: v.datum, namn: v.text || 'Bokförd händelse', v: ['', ore(belopp), ore(saldo)] };
    });
    return [{ id: k, slag: 'rad', kod: k, namn: namnFor(k, x.namn), v: [ore(x.ingaende), ore(saldo - x.ingaende), ore(saldo)], under }];
  });
  return {
    kolumner: ['Ingående', 'Förändring', 'Utgående'], rader, oren: true, underIPdf: true,
    noter: rader.length ? ['Plus är debet och minus är kredit. Därför står försäljning och skulder med minus.'] : [],
  };
}

function verifikationslista(verifikationer: Verifikation[], del: Period, namnFor: (konto: string, namn: string) => string): Rapporttabell {
  const rader = verifikationer.filter((v) => v.datum >= del.fran && v.datum <= del.tom).reverse().map((v): Tabellrad => {
    const t = giltiga(v);
    return {
      id: v.id, slag: 'rad', kod: `${v.serie}${v.nummer}`, namn: v.text || 'Bokförd händelse',
      v: [v.datum, ore(t.reduce((s, r) => s + Math.max(0, r.belopp), 0))],
      under: t.map((r, i) => ({ id: `${v.id}|${i}`, slag: 'rad', kod: r.konto, namn: namnFor(r.konto, r.kontonamn), v: ['', ore(r.belopp)] })),
    };
  });
  return { kolumner: ['Datum', 'Belopp'], rader, oren: true, noter: [] };
}

function neBilaga(data: Bokforingsar): Rapporttabell {
  const del = (rubrik: string, rader: NonNullable<Bokforingsar['ne']>['resultat']): Tabellrad[] => [
    { id: rubrik, slag: 'rubrik', namn: rubrik, v: [] },
    ...rader.map((r): Tabellrad => ({ id: r.rad, slag: r.summa ? 'summa' : 'rad', kod: r.rad, namn: r.namn, v: [r.belopp] })),
  ];
  return {
    kolumner: ['Belopp'], noter: [],
    rader: data.ne ? [...del('Resultaträkning', data.ne.resultat), ...del('Balansräkning', data.ne.balans)] : [],
  };
}

/** Raderna som matchar sökningen på text, nummer, datum eller belopp. */
export function sokRader(rader: Tabellrad[], sok: string): Tabellrad[] {
  const platt = (s: string) => s.toLowerCase().replace(/[\s\u00a0]/g, '').replace(/\./g, ',');
  const q = platt(sok);
  if (!q) return rader;
  return rader.filter((r) => platt([r.kod, r.namn, ...r.v.map((x) => (typeof x === 'number' ? x.toFixed(2) : x))].join(' ')).includes(q));
}

/** Hela kronor. `|| 0` tar bort minustecknet på det som avrundas till noll. */
export function fmtKr(v: number): string {
  return (Math.round(v) || 0).toLocaleString('sv-SE') + ' kr';
}

/** Ett värde i en tabell: belopp utan "kr", text som den är. */
export function fmtCell(v: number | string, oren = false): string {
  if (typeof v === 'string') return v;
  return oren ? (ore(v) || 0).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : (Math.round(v) || 0).toLocaleString('sv-SE');
}
