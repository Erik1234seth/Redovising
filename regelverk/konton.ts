/**
 * Alla konton som koden själv använder i Flöde. De går inte
 * att ta bort på /admin/regelverk. (Zettle och Shopify har sina egna i
 * src/lib/dagskassa.ts.)
 *
 * AI:n väljer konto ur kontoplanen. Koden lägger till betalkontot och momsen,
 * och räknar ut momsrutan, den periodiska sammanställningen och NE-raden ur
 * kontot. Används både på servern och i admin, så inga serverberoenden här.
 */

export type Ruta = '20' | '21' | '22' | '24' | '35' | '36' | '39' | '40' | '41' | '42';

/** Omvänd skattskyldighet: köparen räknar ut momsen och redovisar den. */
export type Omvand = 'eu-tjanst' | 'eu-vara' | 'utanfor-eu-tjanst' | 'sverige-tjanst' | 'sverige-vara' | 'import';

// ---------- betalning ----------

export const FORETAGSKONTO = '1930';
export const PRIVAT_IN = '2013';
export const PRIVAT_UT = '2017';
/** Köp med kreditkort är en skuld tills kortfakturan betalas. */
export const KREDITKORT = '2890';
export const KUNDFORDRAN = '1500';
/** Det Stripe är skyldig kunden: avgiften de drog före utbetalningen, tills deras faktura bokförs. */
export const KORTINLOSARE = '1580';
export const LEVERANTORSSKULD = '2440';
/** Vår egen avgift hos kunden (src/lib/avgift). */
export const AVGIFTSKONTO = '6500';

/** Konton som en affär kan betalas eller avräknas mot, och hur det visas i Flöde. */
export const BETALKONTON: Record<string, string> = {
  '1930': 'Betalt från företagskontot',
  '1910': 'Kontant',
  '1920': 'Plusgiro',
  '1940': 'Annat bankkonto',
  '2013': 'Till privat konto',
  '2017': 'Betalt privat',
  '2012': 'Skattekontot',
  '2890': 'Betalt med kreditkort',
  '2900': 'Förskott',
  '1500': 'Kundfordran',
  '1580': 'Kortinlösare',
  '1600': 'Annan förmedlare',
  '2440': 'Leverantörsskuld',
};

// ---------- moms ----------

export const MOMS_UT: Record<number, string> = { 25: '2611', 12: '2621', 6: '2631' };
export const MOMS_IN = '2641';
/** Omvänd moms: samma belopp ut och in. */
export const OMVAND_UT: Record<number, string> = { 25: '2614', 12: '2624', 6: '2634' };
export const OMVAND_IN_UTLAND = '2645';
export const OMVAND_IN_SVERIGE = '2647';
/** Importmoms ur tullräkningen: beloppet på raden är momsunderlaget, inget betalas. */
export const IMPORTMOMS: Record<string, number> = { '2615': 25, '2625': 12, '2635': 6 };

/** Momsen på de här kontona är utgående: försäljning, sålda inventarier och mottagna förskott. Annars ingående. */
export const harUtgaendeMoms = (konto: string) => /^(3\d{3}|1222|1242|2900)$/.test(konto);

/** Tillgångskonton säger inte om köpet har omvänd moms — där svarar AI:n vad som köpts. */
export const arTillgang = (konto: string) => /^1[0-3]\d{2}$/.test(konto);

/** Betalkonton och moms säger inget om vad affären är. De gamla kontona står med för äldre bokföring. */
export const BETAL_OCH_MOMS = /^(1910|1920|1930|1940|2012|2013|2017|2890|2900|2440|1500|1580|1600|26\d\d)$/;

// ---------- kontona som avgör momsruta, periodisk sammanställning och NE ----------

export interface Koppling {
  /** Rutan i momsdeklarationen. null = kontot hör inte till någon ruta. */
  ruta: Ruta | null;
  /** Raden på NE-bilagan. */
  ne: 'R1' | 'R2' | 'R3' | 'R5' | 'R6' | 'B8';
  /** Kolumnen i den periodiska sammanställningen. */
  ps?: 'varor' | 'tjanster';
  /** Köp på kontot har omvänd moms av den här sorten. */
  omvand?: Omvand;
}

/**
 * Gäller bara det vi bokfört själva. En SIE-fil från ett annat program följer
 * BAS, där samma nummer kan betyda något annat: 6110 är kontorsmaterial i BAS
 * men EU-varor hos oss. Importerade verifikationer går därför på intervallen i
 * eskd.ts och ne.ts. Bara konton som avviker från dem står här.
 */
const KOPPLINGAR: Record<string, Koppling> = {
  '1580': { ruta: null, ne: 'B8' }, // Fordringar på kortinlösare
  // Försäljning
  '3100': { ruta: '42', ne: 'R2' }, // Momsfri i Sverige
  '3110': { ruta: '35', ne: 'R1', ps: 'varor' }, // Varor till annat EU-land
  '3120': { ruta: '39', ne: 'R1', ps: 'tjanster' }, // Tjänster till företag i annat EU-land
  '3130': { ruta: '36', ne: 'R1' }, // Export av varor
  '3140': { ruta: '40', ne: 'R1' }, // Tjänster till företag utanför EU
  '3150': { ruta: '41', ne: 'R1' }, // Byggtjänster, omvänd moms
  '3200': { ruta: null, ne: 'R3' }, // Bilförmån och bostadsförmån
  // Inköp till kundleverans
  '4110': { ruta: '20', ne: 'R5', omvand: 'eu-vara' },
  '4120': { ruta: '21', ne: 'R5', omvand: 'eu-tjanst' },
  '4130': { ruta: null, ne: 'R5' }, // Import — ruta 50 räknas ur importmomsen (momsrader i eskd.ts)
  '4140': { ruta: '22', ne: 'R5', omvand: 'utanfor-eu-tjanst' },
  '4150': { ruta: '24', ne: 'R5', omvand: 'sverige-tjanst' },
  // Inköp till egen drift
  '6110': { ruta: '20', ne: 'R6', omvand: 'eu-vara' },
  '6120': { ruta: '21', ne: 'R6', omvand: 'eu-tjanst' },
  '6130': { ruta: null, ne: 'R6' },
  '6140': { ruta: '22', ne: 'R6', omvand: 'utanfor-eu-tjanst' },
  '6150': { ruta: '24', ne: 'R6', omvand: 'sverige-tjanst' },
};

/** Kopplingen för ett konto vi bokfört själva, eller null när BAS-intervallen gäller. */
export const egetKonto = (konto: string): Koppling | null => KOPPLINGAR[konto] ?? null;

/** Den omvända momsen på ett köp: kontots egen, eller den AI:n angett för en tillgång. */
export const omvandFor = (konto: string, valt: Omvand | null): Omvand | null =>
  KOPPLINGAR[konto]?.omvand ?? (arTillgang(konto) ? valt : null);

/** Försäljning utan svensk moms (ruta 35–42): på de kontona bokförs aldrig någon utgående moms. */
export const utanMoms = (konto: string) => /^(3[5-9]|4[0-2])$/.test(KOPPLINGAR[konto]?.ruta ?? '');

/** Kontona till den periodiska sammanställningen. 3108 och 3308 är de gamla, som finns i äldre bokföring. */
export const PS_KONTON = ['3108', '3308', ...Object.keys(KOPPLINGAR).filter((k) => KOPPLINGAR[k].ps)];

export function psKolumn(konto: string, importerad: boolean): 'varor' | 'tjanster' | null {
  if (konto === '3108') return 'varor';
  if (konto === '3308') return 'tjanster';
  return importerad ? null : egetKonto(konto)?.ps ?? null;
}

/**
 * Kommer verifikationen från ett annat bokföringsprogram? SIE-filer, och
 * verifikationslistor som AI:n läst av ('ai' utan transaktion). Resten har vi
 * bokfört: Flöde, för hand och kassorna.
 */
export const arImporterad = (v: { kalla?: string | null; transaktionId?: string | null }) =>
  v.kalla === 'sie' || (v.kalla === 'ai' && !v.transaktionId);

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const datumUr = (v: unknown) => (typeof v === 'string' && DATUM.test(v.trim()) ? v.trim() : null);

/**
 * Dagen som avgör momsperioden, när den inte är bokföringsdagen: handel med
 * andra länder redovisas när tjänsten utförts eller varan levererats, även om
 * betalningen kommer senare (LÖP-083 och LÖP-085). Null när bokföringsdagen gäller.
 */
export function momsdag(konton: string[], uppgifter: Record<string, unknown> | null | undefined): string | null {
  const leverans = datumUr(uppgifter?.leveransdatum);
  if (!leverans) return null;
  const rutor = new Set(konton.map((k) => egetKonto(k)?.ruta));
  if (['21', '22', '39'].some((r) => rutor.has(r as Ruta))) return leverans;
  if (!rutor.has('20') && !rutor.has('35')) return null;
  // Varor inom EU: när fakturan utfärdats, tidigast vid leverans och senast den 15:e månaden efter
  const [ar, manad] = leverans.split('-').map(Number);
  const senast = `${manad === 12 ? ar + 1 : ar}-${String(manad === 12 ? 1 : manad + 1).padStart(2, '0')}-15`;
  const faktura = datumUr(uppgifter?.fakturadatum) ?? senast;
  return faktura < leverans ? leverans : faktura > senast ? senast : faktura;
}

/** Konton koden bokför på. De går inte att ta bort på /admin/regelverk, och saknas något stoppas inläsningen (las.ts). */
export const KODENS_KONTON = [...new Set([
  ...Object.keys(BETALKONTON), KREDITKORT, KUNDFORDRAN, LEVERANTORSSKULD, AVGIFTSKONTO,
  ...Object.values(MOMS_UT), MOMS_IN, ...Object.values(OMVAND_UT), OMVAND_IN_UTLAND, OMVAND_IN_SVERIGE,
  ...Object.keys(IMPORTMOMS), ...Object.keys(KOPPLINGAR),
])];
