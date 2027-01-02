import { arMomsavrakning, ignoreradeKonton, momsrader, raknaRutor, type Ruta } from './eskd';

/** Det av en verifikation som momsen räknas ur. */
export interface MomsVer {
  id?: string;
  serie: string;
  nummer: string;
  datum: string;
  /** Dagen som avgör momsperioden när den inte är bokföringsdagen. */
  momsdag?: string | null;
  text: string;
  balanserad: boolean;
  importerad?: boolean;
  underlagId?: string | null;
  fileName?: string | null;
  transaktioner: { konto: string; kontonamn: string; belopp: number; borttagen: boolean; tillagd: boolean }[];
}

const kr2 = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const st = (n: number, en: string, flera: string) => `${n} ${n === 1 ? en : flera}`;
const namn = (v: MomsVer) => `${v.serie}${v.nummer}`.trim() || v.datum || v.text || '?';

/**
 * Momsrutorna för en period, räknade ur verifikationerna. Allt som inte kommer
 * med i rutorna räknas upp som varningar — en rad som tyst faller bort syns
 * annars först när Skatteverket hör av sig. Rapporterna räknar med samma.
 */
export function momsForPeriod(verifikationer: MomsVer[], fran: string, tom: string) {
  const varningar: string[] = [];
  // Handel med andra länder redovisas när leveransen skedde, även om den bokförs när den betalas
  const dag = (v: MomsVer) => v.momsdag ?? v.datum;
  const iPerioden = verifikationer.filter((v) => dag(v) >= fran && dag(v) <= tom);
  const tidigare = verifikationer.filter((v) => v.datum >= fran && v.datum <= tom && dag(v) < fran);
  if (tidigare.length) {
    varningar.push(`${st(tidigare.length, 'verifikation', 'verifikationer')} hör till en tidigare momsperiod, eftersom leveransen skedde då. Kontrollera att de är med där: ${tidigare.slice(0, 5).map(namn).join(', ')}`);
  }

  const odaterade = verifikationer.filter((v) => !v.datum);
  if (odaterade.length) {
    varningar.push(`${st(odaterade.length, 'verifikation', 'verifikationer')} saknar datum och kan inte hamna i någon period: ${odaterade.slice(0, 5).map(namn).join(', ')}${odaterade.length > 5 ? ' …' : ''}`);
  }

  const avrakningar = iPerioden.filter((v) => arMomsavrakning(v.transaktioner.filter((t) => !t.borttagen && !t.tillagd)));
  if (avrakningar.length) {
    varningar.push(`${st(avrakningar.length, 'verifikation', 'verifikationer')} mot 2650 (momsavräkning) räknas inte med: ${avrakningar.slice(0, 5).map(namn).join(', ')}`);
  }
  const medrakade = iPerioden.filter((v) => !avrakningar.includes(v));

  // Samma verifikation inläst från två filer (t.ex. SIE-filen och en
  // verifikationslista) dubblar momsen. Samma datum och samma rader i olika
  // filer är nästan alltid det — två lika köp samma dag ligger i samma fil.
  const avtryck = (v: MomsVer) => `${v.datum}|${v.transaktioner.filter((t) => !t.borttagen && !t.tillagd)
    .map((t) => `${t.konto}:${Math.round(t.belopp * 100)}`).sort().join(',')}`;
  const perAvtryck = new Map<string, MomsVer[]>();
  for (const v of medrakade) perAvtryck.set(avtryck(v), [...(perAvtryck.get(avtryck(v)) ?? []), v]);
  const dubbletter = [...perAvtryck.values()].filter((g) => new Set(g.map((v) => v.underlagId ?? v.id)).size > 1);
  if (dubbletter.length) {
    const filer = [...new Set(dubbletter.flat().map((v) => v.fileName || 'okänd fil'))];
    varningar.push(`${st(dubbletter.length, 'verifikation verkar', 'verifikationer verkar')} finnas två gånger, med samma datum och rader i olika filer (${filer.join(', ')}) — momsen blir då för hög: ${dubbletter.slice(0, 5).map((g) => namn(g[0])).join(', ')}${dubbletter.length > 5 ? ' …' : ''}`);
  }

  const obalanserade = medrakade.filter((v) => !v.balanserad);
  if (obalanserade.length) {
    varningar.push(`${st(obalanserade.length, 'verifikation', 'verifikationer')} i perioden går inte jämnt ut men är medräknade: ${obalanserade.slice(0, 5).map(namn).join(', ')}${obalanserade.length > 5 ? ' …' : ''}`);
  }

  const allaRader = medrakade.flatMap((v) => v.transaktioner);
  const struket = allaRader.filter((t) => t.borttagen || t.tillagd).length;
  if (struket) {
    varningar.push(`${st(struket, 'rad', 'rader')} markerade som borttagna eller tillagda i efterhand (SIE #BTRANS/#RTRANS) räknas inte med`);
  }
  const rader = medrakade.flatMap((v) => v.transaktioner
    .filter((t) => !t.borttagen && !t.tillagd).map((t) => ({ ...t, importerad: !!v.importerad })));
  const perVer = medrakade.map((v) => ({
    v, ...momsrader(v.transaktioner.filter((t) => !t.borttagen && !t.tillagd), !!v.importerad),
  }));
  const bidrag = perVer.flatMap((p) => p.rader);
  for (const text of new Set(perVer.flatMap((p) => p.varning ?? []))) {
    const vilka = perVer.filter((p) => p.varning === text).map((p) => namn(p.v));
    varningar.push(`${st(vilka.length, 'verifikation', 'verifikationer')} ${text}: ${vilka.slice(0, 5).join(', ')}${vilka.length > 5 ? ' …' : ''}`);
  }

  for (const k of ignoreradeKonton(rader)) {
    varningar.push(`Konto ${k.konto}${k.kontonamn ? ` ${k.kontonamn}` : ''} (${kr2.format(k.belopp)} kr) hamnar inte i någon ruta`);
  }

  // Vad varje ruta består av, per konto — rapporten visar det när man klickar på rutan
  const perKonto: Partial<Record<Ruta, { konto: string; kontonamn: string; belopp: number }[]>> = {};
  for (const t of bidrag) {
    const lista = (perKonto[t.ruta] ??= []);
    const finns = lista.find((x) => x.konto === t.konto);
    if (finns) finns.belopp = Math.round((finns.belopp + t.belopp) * 100) / 100;
    else lista.push({ konto: t.konto, kontonamn: t.kontonamn, belopp: Math.round(t.belopp * 100) / 100 });
  }
  for (const lista of Object.values(perKonto)) lista?.sort((a, b) => a.konto.localeCompare(b.konto));

  return { rutor: raknaRutor(bidrag), perKonto, antal: medrakade.length, varningar };
}
