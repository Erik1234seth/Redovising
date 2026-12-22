// Texterna på fakturor och offerter, på svenska och engelska.
// Används av fakturasidan, PDF:en och mejlet så att de alltid säger samma sak.

import type { HusavdragTyp } from '@/lib/husavdrag';

export type Fakturasprak = 'sv' | 'en';

export const FAKTURASPRAK: { kod: Fakturasprak; namn: string }[] = [
  { kod: 'sv', namn: 'Svenska' },
  { kod: 'en', namn: 'Engelska' },
];

const SV = {
  fran: 'Från',
  till: 'Till',
  nr: 'Nr',
  orgNr: 'Org-nr',
  momsNr: 'Moms-nr',
  vatNr: 'VAT-nr',
  leveransdatum: 'Leveransdatum',
  dagar: 'dagar',
  beskrivning: 'Beskrivning',
  antal: 'Antal',
  enhet: 'Enhet',
  apris: 'À-pris',
  moms: 'Moms',
  summa: 'Summa',
  summaExkl: 'Summa exkl. moms',
  summering: 'Summering',
  totaltExkl: 'Totalt exkl. moms',
  totaltInkl: 'Totalt inkl. moms',
  attBetala: 'Att betala',
  personnummer: 'Personnummer',
  fastighet: 'Fastighet',
  betalningsinfo: 'Betalningsinfo',
  meddelande: 'Meddelande',
  // Fakturanumret står i fetstil mellan de två delarna
  angeNrFore: 'Ange fakturanummer',
  angeNrEfter: 'som meddelande vid betalning.',
  skickatVia: 'Skickat via',
};

const EN: typeof SV = {
  fran: 'From',
  till: 'To',
  nr: 'No.',
  orgNr: 'Reg. no.',
  momsNr: 'VAT no.',
  vatNr: 'VAT no.',
  leveransdatum: 'Delivery date',
  dagar: 'days',
  beskrivning: 'Description',
  antal: 'Qty',
  enhet: 'Unit',
  apris: 'Unit price',
  moms: 'VAT',
  summa: 'Amount',
  summaExkl: 'Amount excl. VAT',
  summering: 'Summary',
  totaltExkl: 'Total excl. VAT',
  totaltInkl: 'Total incl. VAT',
  attBetala: 'Amount due',
  personnummer: 'Personal identity number',
  fastighet: 'Property',
  betalningsinfo: 'Payment details',
  meddelande: 'Message',
  angeNrFore: 'Please state invoice number',
  angeNrEfter: 'as the payment reference.',
  skickatVia: 'Sent via',
};

// Det som skiljer en faktura från en offert
const DOKUMENT = {
  sv: {
    faktura: { namn: 'Faktura', datum: 'Fakturadatum', forfaller: 'Förfallodatum', nummer: 'Fakturanummer', villkor: 'Betalningsvillkor', totalt: 'Totalt att betala', fragor: 'Frågor om fakturan? Maila till' },
    offert: { namn: 'Offert', datum: 'Offertdatum', forfaller: 'Giltig till', nummer: 'Offertnummer', villkor: 'Giltighetstid', totalt: 'Totalt', fragor: 'Frågor om offerten? Maila till' },
  },
  en: {
    faktura: { namn: 'Invoice', datum: 'Invoice date', forfaller: 'Due date', nummer: 'Invoice number', villkor: 'Payment terms', totalt: 'Total amount due', fragor: 'Questions about this invoice? Email' },
    offert: { namn: 'Quote', datum: 'Quote date', forfaller: 'Valid until', nummer: 'Quote number', villkor: 'Validity', totalt: 'Total', fragor: 'Questions about this quote? Email' },
  },
};

const ENHETER_EN: Record<string, string> = {
  st: 'pcs', styck: 'pcs', tim: 'hrs', timme: 'hrs', timmar: 'hrs', h: 'hrs',
  dag: 'days', dagar: 'days', vecka: 'weeks', veckor: 'weeks', mån: 'months', månad: 'months', månader: 'months',
  år: 'years', paket: 'pkg',
};

const BETALSATT_EN: Record<string, string> = { Kontonummer: 'Account number' };

// Kundens land är fritext på svenska ("Tyskland")
function landPaEngelska(land: string) {
  const sokt = land.trim().toLowerCase();
  const sv = new Intl.DisplayNames(['sv'], { type: 'region', fallback: 'none' });
  const en = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const A = 65;
  for (let i = 0; i < 26 * 26; i++) {
    const kod = String.fromCharCode(A + Math.floor(i / 26), A + (i % 26));
    if (sv.of(kod)?.toLowerCase() === sokt) return en.of(kod) ?? land;
  }
  return land;
}

export function fakturaTexter(sprak: string | null | undefined, dokumenttyp?: string | null) {
  const en = sprak === 'en';
  return {
    ...(en ? EN : SV),
    dok: DOKUMENT[en ? 'en' : 'sv'][dokumenttyp === 'offert' ? 'offert' : 'faktura'],
    husavdrag: (typ: HusavdragTyp) => `${typ.toUpperCase()}${en ? ' tax deduction' : '-avdrag'}`,
    skatteverket: (betalar: string, resten: string) => en
      ? `You pay ${betalar}. The remaining ${resten} is claimed from the Swedish Tax Agency.`
      : `Du betalar ${betalar}. Resterande ${resten} begärs från Skatteverket.`,
    momsPa: (sats: number, netto: string) => en ? `VAT ${sats}% on ${netto}` : `Moms ${sats}% på ${netto}`,
    amne: (dokument: string, saljare: string) => `${dokument} ${en ? 'from' : 'från'} ${saljare}`,
    sida: (nr: number, av: number) => en ? `Page ${nr} of ${av}` : `Sida ${nr} av ${av}`,
    enhetsnamn: (enhet: string) => en ? ENHETER_EN[enhet.trim().toLowerCase()] ?? enhet : enhet,
    landsnamn: (land: string) => en ? landPaEngelska(land) : land,
    // Sparas som "Kontonummer: 1234-12345"
    betalning: (info: string) => en ? info.replace(/^([^:\n]+):/, (hel, etikett) => BETALSATT_EN[etikett] ? `${BETALSATT_EN[etikett]}:` : hel) : info,
  };
}
