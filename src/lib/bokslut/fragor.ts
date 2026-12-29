import type { Bokslutsfraga, Falt, Val } from './typer';

/**
 * Frågorna inför bokslutet, efter kollegans kravspecifikation för K1
 * (december 2026). Siffran vid varje fråga är steget i den.
 *
 * Koden avgör vem som får vilken fråga, ur det vi redan vet (./fakta). Ingen AI.
 * Listan räknas fram varje gång sidan öppnas, så en fråga försvinner
 * av sig själv när uppgiften kommit in på annat sätt.
 *
 * Frågorna ska gå att svara på med ett tryck. Följdfälten syns bara för den
 * som svarar ja.
 */

export interface Fakta {
  ar: number;
  startAr: number | null;
  /** Kunden redovisar moms, så priser anges utan moms. */
  moms: boolean;
  /** Månaderna (1–12) som vi varken har bokfört eller fått något från. */
  tommaManader: number[];
  /** Inget alls från året. */
  tomt: boolean;
  /** Konton med minst en rad under året. */
  konton: Set<string>;
  /** Konton som har ett saldo in i året, ur SIE-filen eller NE-uppgifterna. */
  ibKonton: Set<string>;
  /** Intäkter minus kostnader hittills. */
  resultat: number;
  /** Operatörerna bakom telefon- och internetkostnader utan avdragen privat del. Null när det inte finns några. */
  odeladTele: string[] | null;
  /** Obetalda fakturor vi redan har, i klartext. */
  kundfakturor: string[];
  leverantorsfakturor: string[];
}

const NEJ: Val = { text: 'Nej' };
const text = (id: string, etikett: string, mer: Partial<Falt> = {}): Falt => ({ id, etikett, typ: 'text', ...mer });
const valfri = (id: string, etikett: string, mer: Partial<Falt> = {}): Falt => ({ id, etikett, typ: 'text', valfri: true, ...mer });
const belopp = (id: string, etikett: string, mer: Partial<Falt> = {}): Falt => ({ id, etikett, typ: 'belopp', ...mer });
const fil = (id: string, etikett: string, mer: Partial<Falt> = {}): Falt => ({ id, etikett, typ: 'fil', ...mer });

const MANADER = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const och = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} och ${l[l.length - 1]}`);

/** [1,2,3,7] → "januari till mars och juli". */
export function manadsText(nr: number[]): string {
  const grupper: number[][] = [];
  for (const m of nr) {
    const sista = grupper[grupper.length - 1];
    if (sista && sista[sista.length - 1] === m - 1) sista.push(m); else grupper.push([m]);
  }
  return och(grupper.map((g) => (g.length > 2 ? `${MANADER[g[0] - 1]} till ${MANADER[g[g.length - 1] - 1]}` : och(g.map((m) => MANADER[m - 1])))));
}

/** Något konto som börjar på någon av siffrorna. */
const har = (konton: Set<string>, ...borjar: string[]) => [...konton].some((k) => borjar.some((b) => k.startsWith(b)));

const fakturafalt = (vem: string): Val => ({
  text: 'Ja',
  nagonAv: ['filer', 'skrivet'],
  falt: [
    fil('filer', 'Ladda upp fakturorna', { kort: 'Fakturor' }),
    text('skrivet', `Eller skriv ${vem}, belopp och datum`, { kort: 'Skrivet av kunden' }),
    valfri('delvis', vem === 'kund' ? 'Är någon delvis betald, eller tror du att någon inte betalar?' : 'Är någon delvis betald? Skriv hur mycket.'),
  ],
});

/**
 * Alla frågor i ordning. De kunden ska få har ett skäl (varfor). De andra är
 * med för att ett svar ska gå att läsa och ändra också när frågan inte längre
 * behövs.
 */
export function allaFragor(f: Fakta): Bokslutsfraga[] {
  const { ar } = f;
  const balansdag = '31 december';
  const forstaAret = f.startAr === ar;
  const varor = har(f.konton, '40', '41', '42', '43', '44', '14') || har(f.ibKonton, '14');
  const lokal = har(f.konton, '50', '51');
  const bil = har(f.konton, '56', '124') || har(f.ibKonton, '124');
  const ut: Bokslutsfraga[] = [];
  const fraga = (nar: string | false, q: Omit<Bokslutsfraga, 'varfor'>) => { ut.push(nar ? { ...q, varfor: nar } : q); };

  // ── 3. Årets underlag ──
  fraga('Alla får frågan', {
    id: 'underlag',
    fraga: `Har vi fått allt från ${ar}?`,
    forklaring: `Kvitton, fakturor och kontoutdrag, också sådant du betalat privat åt firman.${
      f.tomt ? ` Vi har inget från ${ar} än.` : f.tommaManader.length ? ` Vi har inget från ${manadsText(f.tommaManader)}.` : ''}`,
    val: [
      { text: 'Ja, allt' },
      { text: 'Nej, något saknas', nagonAv: ['filer', 'vad'], falt: [fil('filer', 'Ladda upp det som saknas', { kort: 'Filer' }), text('vad', 'Eller skriv vad som saknas', { kort: 'Saknas' })] },
    ],
  });

  // ── 4.1 Obetalda fakturor ──
  fraga('Alla får frågan', {
    id: 'kundfakturor',
    fraga: `Hade dina kunder ${f.kundfakturor.length ? 'fler ' : ''}fakturor kvar att betala den ${balansdag}?`,
    forklaring: 'Ta med fakturor som betalades först efter årsskiftet, även i januari. Ta också med jobb som var klara men inte fakturerade.',
    kanda: f.kundfakturor,
    val: [NEJ, fakturafalt('kund')],
  });
  fraga('Alla får frågan', {
    id: 'leverantorsfakturor',
    fraga: `Hade du själv ${f.leverantorsfakturor.length ? 'fler ' : ''}fakturor som inte var helt betalda den ${balansdag}?`,
    forklaring: 'Ta med fakturor som du betalade först efter årsskiftet, även i januari.',
    kanda: f.leverantorsfakturor,
    val: [NEJ, fakturafalt('företag')],
  });

  // ── 4.2 Varulager ──
  fraga(varor && 'Kunden köper in varor eller material', {
    id: 'lager',
    fraga: `Hade du varor eller material kvar den ${balansdag}?`,
    forklaring: 'Det du köpt in för att sälja eller använda i dina jobb. Verktyg och utrustning räknas inte.',
    val: [NEJ, {
      text: 'Ja',
      nagonAv: ['lista', 'varor'],
      falt: [
        fil('lista', 'Har du redan en lista? Ladda upp den', { kort: 'Inventeringslista', arkivnamn: `Inventeringslista ${ar}` }),
        {
          id: 'varor', etikett: 'Eller fyll i här', kort: 'Lagret', typ: 'rader', hjalp: `Skriv priset du betalade${f.moms ? ', utan moms' : ''}.`, summera: ['antal', 'pris'],
          kolumner: [{ id: 'vara', etikett: 'Vara', typ: 'text' }, { id: 'antal', etikett: 'Antal', typ: 'tal' }, { id: 'pris', etikett: 'Pris per styck', typ: 'belopp' }],
        },
        { id: 'raknat', etikett: 'Vilken dag räknade du?', typ: 'datum' },
        valfri('skick', 'Är något skadat, gammalt eller egentillverkat?'),
        { id: 'intyg', etikett: 'Jag försäkrar på heder och samvete att allt lager är med.', typ: 'intyg' },
      ],
    }],
  });

  // ── 4.4 Förskott och leasing ──
  const forskott = (datum: string): Falt => ({
    id: 'poster', etikett: 'Vad gällde det?', typ: 'rader',
    kolumner: [{ id: 'vad', etikett: 'Vad', typ: 'text' }, { id: 'belopp', etikett: 'Belopp', typ: 'belopp' }, { id: 'datum', etikett: datum, typ: 'datum' }],
  });
  fraga('Alla får frågan', {
    id: 'forskott_kund',
    fraga: `Hade du fått betalt för jobb du inte hade börjat med den ${balansdag}?`,
    forklaring: 'Ta bara med det som är över 5 000 kr. Räkna ihop delbetalningar för samma jobb.',
    val: [NEJ, { text: 'Ja', falt: [forskott('Klart ungefär')] }],
  });
  fraga('Alla får frågan', {
    id: 'forskott_leverantor',
    fraga: `Hade du betalat för något som inte hade börjat den ${balansdag}?`,
    forklaring: 'Till exempel en försäkring eller en kurs som börjar i januari. Ta bara med det som är över 5 000 kr.',
    val: [NEJ, { text: 'Ja', falt: [forskott('Börjar')] }],
  });
  fraga(har(f.konton, '5615', '52') && 'Kunden hyr eller leasar något', {
    id: 'leasing',
    fraga: `Betalade du en första förhöjd hyra på något du leasar under ${ar}?`,
    val: [NEJ, { text: 'Ja', falt: [belopp('belopp', 'Hur stor var den?'), fil('avtal', 'Ladda upp avtalet', { kort: 'Avtalet', arkivnamn: 'Leasingavtal' })] }],
  });

  // ── 4.6 Övriga balansposter ──
  fraga(har(f.konton, '191') && 'Kunden har kontanter i bokföringen', {
    id: 'kassa',
    fraga: `Fanns det kontanter i kassan den ${balansdag}?`,
    val: [NEJ, { text: 'Ja', falt: [belopp('belopp', 'Hur mycket?')] }],
  });
  fraga(har(f.konton, '2421') && 'Kunden säljer presentkort', {
    id: 'presentkort',
    fraga: `Hade du sålt presentkort som inte var använda den ${balansdag}?`,
    val: [NEJ, { text: 'Ja', falt: [belopp('belopp', 'Hur mycket är de värda tillsammans?')] }],
  });
  fraga((har(f.konton, '233', '235', '239', '841') || har(f.ibKonton, '233', '235', '239')) && 'Kunden har lån eller ränta i bokföringen', {
    id: 'lan',
    fraga: 'Kan du skicka årsbeskedet för firmans lån?',
    forklaring: 'Det kommer från banken i januari och visar skulden och räntan.',
    val: [{ text: 'Ja', falt: [fil('filer', 'Ladda upp årsbeskedet', { kort: 'Årsbesked', arkivnamn: `Årsbesked lån ${ar}` })] }, { text: 'Firman har inget lån' }],
  });

  // ── 4.3 Inventarier ──
  fraga((!forstaAret || har(f.konton, '12')) && 'Firman kan ha utrustning sedan tidigare', {
    id: 'utrustning',
    fraga: `Har du sålt eller slängt någon utrustning under ${ar}?`,
    forklaring: 'Maskiner, verktyg, datorer och bilar som firman äger.',
    val: [NEJ, {
      text: 'Ja',
      falt: [{
        id: 'saker', etikett: 'Vad var det?', typ: 'rader', hjalp: 'Skriv 0 kr för det du slängde.',
        kolumner: [{ id: 'vad', etikett: 'Vad', typ: 'text' }, { id: 'pris', etikett: 'Såld för', typ: 'belopp' }, { id: 'datum', etikett: 'Datum', typ: 'datum' }],
      }],
    }],
  });

  // ── 4.5 Bil, resor och arbete hemma ──
  const journal = fil('journal', 'Ladda upp körjournalen', { kort: 'Körjournal', arkivnamn: `Körjournal ${ar}` });
  fraga('Alla får frågan', {
    id: 'egen_bil',
    fraga: `Har du kört din egen bil i jobbet under ${ar}?`,
    forklaring: 'En bil som du äger eller leasar privat. Resor mellan hemmet och en fast arbetsplats räknas inte.',
    val: [NEJ, {
      text: 'Ja',
      nagonAv: ['journal', 'resor'],
      falt: [
        { id: 'mil', etikett: 'Hur många mil?', typ: 'tal', enhet: 'mil', max: 20000 },
        journal,
        text('resor', 'Eller skriv resorna: datum, vart, varför och mil', { kort: 'Resorna' }),
      ],
    }],
  });
  fraga(bil && 'Kunden har bilkostnader i bokföringen', {
    id: 'firmabil',
    fraga: `Har du kört firmans bil privat under ${ar}?`,
    forklaring: 'Resor mellan hemmet och jobbet räknas som privata.',
    val: [
      { text: 'Firman har ingen bil' }, NEJ, { text: 'Högst 10 gånger och 100 mil', falt: [{ ...journal, valfri: true }] },
      { text: 'Mer än så', falt: [text('bil', 'Vilket registreringsnummer har bilen?'), { ...journal, valfri: true }] },
    ],
  });
  fraga(lokal && 'Kunden har en lokal', {
    id: 'arbetsresor',
    fraga: `Reste du mellan hemmet och din lokal under ${ar}?`,
    forklaring: 'Det kan ge avdrag när resorna kostar mer än 15 000 kr på ett år.',
    val: [{ text: 'Nej, eller sällan' }, {
      text: 'Ja',
      falt: [
        { id: 'satt', etikett: 'Hur reste du?', typ: 'val', alternativ: ['Egen bil', 'Firmans bil', 'Kollektivt', 'Annat'] },
        { id: 'km', etikett: 'Hur långt är det enkel väg?', typ: 'tal', enhet: 'km', max: 1000 },
        { id: 'dagar', etikett: 'Ungefär hur många dagar?', typ: 'tal', enhet: 'dagar', max: 366 },
        { id: 'tid', etikett: 'Sparade du minst två timmar om dagen på att ta bilen?', typ: 'val', alternativ: ['Ja', 'Nej'], valfri: true },
        { id: 'kostnad', etikett: 'Vad kostade kollektivtrafiken under året?', typ: 'belopp', valfri: true },
      ],
    }],
  });
  fraga('Alla får frågan', {
    id: 'overnattning',
    fraga: `Har du sovit borta i jobbet under ${ar}?`,
    forklaring: 'Mer än 5 mil från både hemmet och din arbetsplats.',
    val: [NEJ, {
      text: 'Ja',
      falt: [
        {
          id: 'resor', etikett: 'Vilka resor var det?', typ: 'rader',
          kolumner: [
            { id: 'vart', etikett: 'Vart och varför', typ: 'text' }, { id: 'ut', etikett: 'Åkte, dag', typ: 'datum' }, { id: 'utTid', etikett: 'Åkte, klockan', typ: 'text' },
            { id: 'hem', etikett: 'Hemma, dag', typ: 'datum' }, { id: 'hemTid', etikett: 'Hemma, klockan', typ: 'text' },
          ],
        },
        valfri('maltider', 'Betalade någon annan några måltider? Skriv vilka.'),
        fil('boende', 'Kvitto på boendet, om vi inte har fått det', { valfri: true }),
      ],
    }],
  });
  fraga(!lokal && 'Kunden har ingen lokal i bokföringen', {
    id: 'arbetsrum',
    fraga: `Jobbade du hemma under ${ar}?`,
    forklaring: 'För avdrag behövs minst 800 timmar på ett helt år, eller en del av bostaden som bara används till jobbet.',
    val: [{ text: 'Nej, eller sällan' }, {
      text: 'Ja',
      falt: [
        { id: 'timmar', etikett: 'Ungefär hur många timmar under året?', typ: 'tal', enhet: 'timmar', max: 8784 },
        { id: 'boende', etikett: 'Hur bor du?', typ: 'val', alternativ: ['Eget eller makes hus', 'Bostadsrätt', 'Hyresrätt'] },
        { id: 'rum', etikett: 'Har du ett rum som bara används till jobbet?', typ: 'val', alternativ: ['Ja', 'Nej'] },
        valfri('yta', 'Hur stort är rummet, och hela bostaden?'),
      ],
    }],
  });

  // ── 3. Delade kostnader (2026: bara där fördelningen saknas) ──
  fraga(f.odeladTele !== null && 'Telefon eller internet är bokfört utan privat del', {
    id: 'andel_tele',
    fraga: 'Hur stor del av telefon och internet använder du i firman?',
    forklaring: f.odeladTele?.length ? `Det gäller ${och(f.odeladTele)}.` : undefined,
    val: [{ text: 'Allt' }, { text: 'En del', falt: [{ id: 'procent', etikett: 'Ungefär hur många procent?', typ: 'tal', enhet: '%', max: 100 }] }],
  });

  // ── 4.5 Privata uttag ──
  fraga(varor && 'Kunden köper in varor eller material', {
    id: 'uttag',
    fraga: `Har du tagit varor ur firman för eget bruk under ${ar}?`,
    val: [NEJ, { text: 'Ja', falt: [text('vad', 'Vad tog du?'), belopp('varde', 'Vad hade en kund betalat för det?')] }],
  });

  // ── 6. Uppgifter till NE ──
  fraga('Alla får frågan', {
    id: 'arbetstid',
    fraga: `Hur mycket jobbade du i firman under ${ar}?`,
    val: [{ text: 'Heltid' }, { text: 'Deltid' }, { text: 'Nästan inget' }],
  });
  fraga('Alla får frågan', {
    id: 'sjukpenning',
    fraga: `Fick du sjukpenning för firman under ${ar}?`,
    forklaring: 'Från Försäkringskassan, för inkomsten du har i firman.',
    val: [NEJ, { text: 'Ja', falt: [belopp('belopp', 'Hur mycket, före skatt?')] }],
  });
  fraga('Alla får frågan', {
    id: 'pension',
    fraga: `Betalade du till ett eget pensionssparande under ${ar}?`,
    forklaring: 'Den allmänna pensionen räknas inte.',
    val: [NEJ, { text: 'Ja', falt: [belopp('belopp', 'Hur mycket?'), fil('besked', 'Årsbesked från försäkringsbolaget', { valfri: true, arkivnamn: `Pensionssparande ${ar}` })] }],
  });
  fraga(!f.tomt && f.resultat < 0 && f.startAr !== null && ar - f.startAr <= 4 && 'Förlust hittills, och firman är högst fem år', {
    id: 'liknande',
    fraga: 'Hade du drivit något liknande innan du startade firman?',
    forklaring: 'Det avgör om en förlust kan dras av mot din lön.',
    val: [NEJ, { text: 'Ja', falt: [text('vad', 'Vad, och vilka år?')] }, { text: 'Tog över den från en närstående', falt: [text('vad', 'Av vem, och när?')] }],
  });

  // ── 2. Ingående balans och förra året ──
  const poster = (id: string, etikett: string): Falt => ({
    id, etikett, typ: 'rader', kolumner: [{ id: 'vad', etikett: 'Vad', typ: 'text' }, { id: 'varde', etikett: 'Belopp', typ: 'belopp' }],
  });
  fraga(forstaAret && 'Första räkenskapsåret', {
    id: 'start',
    fraga: 'Hade företaget några tillgångar eller skulder när du startade?',
    forklaring: 'Till exempel pengar, varor eller utrustning som du hade från början.',
    val: [NEJ, { text: 'Ja', nagonAv: ['tillgangar', 'skulder'], falt: [poster('tillgangar', 'Det firman hade'), poster('skulder', 'Skulder')] }],
  });
  // Förra årets NE-bilaga och slutskattebeskedet frågar vi inte efter: byrån hämtar dem hos Skatteverket (Erik 2026-12-29)

  return ut;
}
