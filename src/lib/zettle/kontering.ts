/**
 * Gör om en dags Zettle-data till en verifikation — en "dagskassa".
 *
 * Köpen (Purchase API) ger försäljningen: intäkt och utgående moms per
 * momssats på kreditsidan, och på debetsidan det betalsätt kunden betalade med.
 * Kortbetalningar hamnar på 1580 (fordran på Zettle) tills Zettle betalar ut.
 *
 * Kontohändelserna (Finance API) ger det som händer med pengarna hos Zettle:
 * avgifter och utbetalningar till banken, båda mot 1580. PAYMENT-händelserna
 * hoppas över — det är samma kortbetalningar som redan bokats via köpen.
 *
 * Allt räknas i ören och avrundas först när raderna byggs, så att
 * verifikationen alltid balanserar på öret. Återbetalningar har negativa
 * belopp i Zettle och vänder därmed tecknen av sig själva.
 */

import { MOMSKONTON, Summor, type Konteringsrad } from '../dagskassa';

export interface ZettleProduct {
  type?: string;
  quantity?: string;
  unitPrice?: number;
  discountValue?: number;
  vatPercentage?: number;
}

export interface ZettlePayment {
  type: string;
  amount: number;
  gratuityAmount?: number;
}

export interface ZettlePurchase {
  amount: number;
  vatAmount: number;
  /** Försäljningen INKLUSIVE moms per momssats, trots namnet. Köpets moms finns bara i vatAmount. */
  groupedVatAmounts?: Record<string, number>;
  products?: ZettleProduct[];
  payments?: ZettlePayment[];
}

export interface Kontohandelse {
  typ: string;
  belopp: number;
}

export type { Konteringsrad };

/** Vart pengarna tar vägen för varje betalsätt. */
function betalkonto(typ: string): string {
  switch (typ) {
    case 'IZETTLE_CASH':
      return '1910';
    // Swish går direkt till kundens bank, inte via Zettle-kontot
    case 'SWISH':
      return '1930';
    case 'IZETTLE_INVOICE':
      return '1510';
    // Presentkort och tillgodokvitton löser in en skuld som bokades när de såldes
    case 'GIFTCARD':
    case 'STORE_CREDIT':
      return '2420';
    // Kort, onlinekort, PayPal och Klarna — pengarna går via Zettle
    default:
      return '1580';
  }
}

/**
 * Motkontot till 1580 för varje typ av kontohändelse. Typer som saknas här
 * (förskott, frysta medel, justeringar) bokas inte automatiskt utan räknas
 * upp som ohanterade, så att någon tittar på dem.
 */
const HANDELSEKONTO: Record<string, string | null> = {
  PAYMENT: null,
  PAYMENT_FEE: '6570',
  INVOICE_PAYMENT_FEE: '6570',
  CASHBACK: '6570',
  PAYOUT: '1930',
  FAILED_PAYOUT: '1930',
  INVOICE_PAYMENT: '1510',
};

/** Dricks är personalens pengar, inte försäljning. */
const DRICKSKONTO = '2890';

function konteraKop(p: ZettlePurchase, s: Summor) {
  // Debet: det kunden betalade, per betalsätt. Betalningarna räknas med
  // dricksen, så försäljningen blir betalt minus dricks — oavsett om Zettle
  // tar med dricksen i köpets amount eller inte
  let betalt = 0;
  let dricks = 0;
  if (p.payments?.length) {
    for (const pay of p.payments) {
      s.add(betalkonto(pay.type), pay.amount);
      betalt += pay.amount;
      dricks += pay.gratuityAmount ?? 0;
    }
  } else {
    s.add('1580', p.amount);
    betalt = p.amount;
  }
  s.add(DRICKSKONTO, -dricks);
  const forsaljning = betalt - dricks;

  // Sålda presentkort är en skuld tills de används, inte en intäkt
  const presentkort = (p.products ?? [])
    .filter((r) => r.type === 'GIFTCARD')
    .reduce((sum, r) => sum + Math.round((r.unitPrice ?? 0) * Number(r.quantity ?? 1)) - (r.discountValue ?? 0), 0);
  s.add('2420', -presentkort);

  // Intäkt och moms per momssats. Zettle ger försäljningen inklusive moms per
  // sats, så momsen räknas ur den. Summan ska bli köpets vatAmount: Zettle
  // avrundar per vara, så öresskillnaden läggs på den största satsen.
  const satser = Object.entries(p.groupedVatAmounts ?? {})
    .map(([satsText, brutto]) => ({ sats: Number(satsText), brutto }))
    .filter((r) => r.sats && r.brutto)
    .map((r) => ({ ...r, moms: Math.round((r.brutto * r.sats) / (100 + r.sats)) }))
    .sort((a, b) => Math.abs(b.brutto) - Math.abs(a.brutto));
  if (satser.length) satser[0].moms += p.vatAmount - satser.reduce((sum, r) => sum + r.moms, 0);

  let nettoKvar = forsaljning - p.vatAmount - presentkort;
  let storstaIntakt: { konto: string; netto: number } | null = null;
  for (const { sats, brutto, moms } of satser) {
    const konton = MOMSKONTON[sats] ?? MOMSKONTON[25];
    const netto = brutto - moms;
    s.add(konton.moms, -moms);
    s.add(konton.intakt, -netto);
    nettoKvar -= netto;
    if (!storstaIntakt || Math.abs(netto) > Math.abs(storstaIntakt.netto)) storstaIntakt = { konto: konton.intakt, netto };
  }

  // Det som blir kvar är momsfri försäljning — eller bara avrundning, när
  // köpet saknar momsfria varor och resten är några ören
  const harMomsfritt = (p.products ?? []).some((r) => r.type !== 'GIFTCARD' && !r.vatPercentage);
  if (!harMomsfritt && storstaIntakt && Math.abs(nettoKvar) <= 100) s.add(storstaIntakt.konto, -nettoKvar);
  else s.add('3004', -nettoKvar);
}

export interface Dagskassa {
  rader: Konteringsrad[];
  /** Kontohändelser som inte bokades automatiskt, t.ex. förskott eller frysta medel. */
  ohanterade: Kontohandelse[];
}

export function konteraDag(kop: ZettlePurchase[], handelser: Kontohandelse[]): Dagskassa {
  const s = new Summor();
  for (const p of kop) konteraKop(p, s);

  const ohanterade: Kontohandelse[] = [];
  for (const h of handelser) {
    const motkonto = HANDELSEKONTO[h.typ];
    if (motkonto === null) continue;
    if (motkonto === undefined) {
      ohanterade.push(h);
      continue;
    }
    // Pengar in på Zettle-kontot är positiva: 1580 ökar, motkontot krediteras
    s.add('1580', h.belopp);
    s.add(motkonto, -h.belopp);
  }

  // Ska inte hända, men om Zettles siffror inte går jämnt ut syns det på
  // 3740 i stället för att verifikationen blir obalanserad
  s.add('3740', -s.total());

  return { rader: s.rader(), ohanterade };
}
