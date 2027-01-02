import { jsPDF } from 'jspdf';
import { fmtCell, fmtKr, type Rapporttabell, type Tabellrad } from './rapporter';
import { BRAND } from './brand';

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

const NAV_BG = rgb(BRAND.navy);
/** Förlust och minusbelopp. */
const MINUS = rgb(BRAND.error);
const SLATE_700: [number, number, number] = [51, 65, 85];
const SLATE_500: [number, number, number] = [71, 85, 105];
const SLATE_400: [number, number, number] = [148, 163, 184];
const SLATE_100: [number, number, number] = [241, 245, 249];
const WHITE: [number, number, number] = [255, 255, 255];
const EMERALD: [number, number, number] = [5, 150, 105];

/** Helvetica i jsPDF saknar U+2212 (minus) och smala mellanslag, som Intl skriver. */
const utskrivbar = (t: string) => t.replace(/\u2212/g, '-').replace(/[\u00a0\u202f]/g, ' ');

function createDoc() {
  return new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
}

function drawHeader(doc: jsPDF, title: string, subtitle: string) {
  doc.setFillColor(...NAV_BG);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(...WHITE);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, 13);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(subtitle, 14, 21);
  doc.text('Enkla Bokslut', 196, 13, { align: 'right' });
  doc.text(new Date().toLocaleDateString('sv-SE'), 196, 21, { align: 'right' });
}

function drawFooter(doc: jsPDF) {
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...SLATE_100);
    doc.line(14, 284, 196, 284);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...SLATE_400);
    doc.text('Genererad av Enkla Bokslut · app.enklabokslut.se', 14, 289);
    doc.text(`Sida ${i} av ${pageCount}`, 196, 289, { align: 'right' });
  }
}

function drawSectionHeader(doc: jsPDF, text: string, y: number): number {
  doc.setFillColor(...SLATE_100);
  doc.rect(14, y, 182, 7, 'F');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...SLATE_400);
  doc.text(text.toUpperCase(), 17, y + 5);
  return y + 7;
}

function drawTableRow(
  doc: jsPDF,
  left: string,
  right: string,
  y: number,
  opts: { bold?: boolean; valueColor?: [number, number, number]; shade?: boolean } = {}
): number {
  if (opts.shade) {
    doc.setFillColor(...SLATE_100);
    doc.rect(14, y, 182, 7.5, 'F');
  }
  doc.setFontSize(9);
  doc.setFont('helvetica', opts.bold ? 'bold' : 'normal');
  doc.setTextColor(...(opts.bold ? SLATE_700 : [71, 85, 105] as [number,number,number]));
  doc.text(left, 17, y + 5.5);
  doc.setTextColor(...(opts.valueColor ?? (opts.bold ? SLATE_700 : [71, 85, 105] as [number,number,number])));
  doc.text(right, 193, y + 5.5, { align: 'right' });
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y + 7.5, 196, y + 7.5);
  return y + 7.5;
}

function drawTotalRow(doc: jsPDF, left: string, right: string, y: number, color: [number,number,number] = NAV_BG): number {
  doc.setFillColor(...color);
  doc.rect(14, y, 182, 9, 'F');
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...WHITE);
  doc.text(left, 17, y + 6.5);
  doc.text(right, 193, y + 6.5, { align: 'right' });
  return y + 9;
}

// ─── Kundens rapporter ───────────────────────────────────────────────────────
/** En rapport ur kundportalen (@/lib/rapporter) som PDF. */
export function exportRapportPDF(titel: string, period: string, tabell: Rapporttabell, firma: string) {
  byggRapportPDF(titel, period, tabell, firma).save(`${titel}_${period}.pdf`.replace(/\s+/g, '_'));
}

/** Själva dokumentet — skilt från nedladdningen så att det går att prova. */
export function byggRapportPDF(titel: string, period: string, tabell: Rapporttabell, firma: string): jsPDF {
  const doc = createDoc();
  drawHeader(doc, titel, firma ? `${firma} · ${period}` : period);
  const antal = tabell.kolumner.length;
  const kolumn = 30;
  /** Högerkanten för värdekolumn i. */
  const hoger = (i: number) => 193 - (antal - 1 - i) * kolumn;
  const kapa = (text: string, bredd: number) => {
    if (doc.getTextWidth(text) <= bredd) return text;
    let t = text;
    while (t && doc.getTextWidth(`${t}…`) > bredd) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };
  let y = 34;
  const kolumnrubriker = () => {
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...SLATE_400);
    tabell.kolumner.forEach((k, i) => doc.text(k, hoger(i), y + 4, { align: 'right' }));
    y += 7;
  };
  const plats = (hojd: number) => { if (y + hojd > 280) { doc.addPage(); y = 14; kolumnrubriker(); } };
  const rad = (r: Tabellrad, indrag: number) => {
    const summa = r.slag === 'summa';
    const hojd = indrag ? 5.5 : 7.5;
    // En rubrik ska inte stå ensam längst ner på sidan
    plats(r.slag === 'rubrik' ? 22 : hojd);
    if (r.slag === 'rubrik') { y = drawSectionHeader(doc, r.namn, y + 2); return; }
    if (summa) { doc.setFillColor(...SLATE_100); doc.rect(14, y, 182, hojd, 'F'); }
    doc.setFontSize(indrag ? 7.5 : 9);
    doc.setFont('helvetica', summa ? 'bold' : 'normal');
    doc.setTextColor(...(summa ? SLATE_700 : SLATE_500));
    const bas = y + hojd - 2;
    const vansterkant = 17 + indrag;
    const kodbredd = r.kod ? doc.getTextWidth(`${r.kod}  `) : 0;
    if (r.kod) doc.text(r.kod, vansterkant, bas);
    // Texten får gå in under tomma kolumner, men aldrig in i ett värde
    const forsta = r.v.findIndex((x) => x !== '');
    const slut = forsta < 0 ? 193 : hoger(forsta) - kolumn + 2;
    doc.text(kapa(utskrivbar(r.namn), slut - vansterkant - kodbredd), vansterkant + kodbredd, bas);
    r.v.forEach((x, i) => {
      if (typeof x === 'number' && x < 0) doc.setTextColor(...MINUS); else doc.setTextColor(...(summa ? SLATE_700 : SLATE_500));
      doc.text(utskrivbar(fmtCell(x, tabell.oren)), hoger(i), bas, { align: 'right' });
    });
    if (!indrag) { doc.setDrawColor(226, 232, 240); doc.line(14, y + hojd, 196, y + hojd); }
    y += hojd;
  };

  kolumnrubriker();
  for (const r of tabell.rader) {
    rad(r, 0);
    if (tabell.underIPdf) for (const u of r.under ?? []) rad(u, 6);
  }
  for (const not of tabell.noter) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    const rader = doc.splitTextToSize(utskrivbar(not), 182) as string[];
    if (y + 5 + rader.length * 4 > 280) { doc.addPage(); y = 14; }
    doc.setTextColor(...SLATE_400);
    doc.text(rader, 14, y + 6);
    y += 4 + rader.length * 4;
  }
  drawFooter(doc);
  return doc;
}

// ─── Förenklat årsbokslut (K1) ─────────────────────────────────────────────────
/**
 * Förenklat årsbokslut enligt BFNAR 2006:1 (K1). Uppställningen är NE-bilagans
 * räkenskapsschema — K1 bygger på den — med resultaträkning, balansräkning och
 * plats för näringsidkarens underskrift med datum, som bokföringslagen kräver.
 */
export interface ArsbokslutData {
  ar: number;
  namn: string;
  personnummer: string;
  verksamhet: string;
  resultat: { rad: string; namn: string; belopp: number; intakt: boolean }[];
  bokfortResultat: number;
  tillgangar: { rad: string; namn: string; belopp: number }[];
  summaTillgangar: number;
  egetKapital: number;
  skulder: { rad: string; namn: string; belopp: number }[];
}

export function exportArsbokslutPDF(data: ArsbokslutData) {
  byggArsbokslutPDF(data).save(`Arsbokslut_${data.ar}_${data.personnummer}.pdf`);
}

/** Själva dokumentet — skilt från nedladdningen så att det går att prova. */
export function byggArsbokslutPDF(data: ArsbokslutData): jsPDF {
  // Intl skriver minus som U+2212, som Helvetica i jsPDF inte har — det blir ett citattecken
  const kr = (n: number) => fmtKr(n).replace(/−/g, '-');
  const doc = createDoc();
  drawHeader(doc, 'Förenklat årsbokslut', `Räkenskapsår ${data.ar}-01-01 – ${data.ar}-12-31`);
  const pnr = data.personnummer.replace(/^(\d{8})(\d{4})$/, '$1-$2');

  let y = 36;
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...SLATE_700);
  doc.text(data.namn || '—', 14, y + 4);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Personnummer ${pnr}`, 14, y + 10);
  if (data.verksamhet) doc.text(`Verksamhet: ${data.verksamhet}`, 14, y + 15);
  doc.text('Upprättat enligt BFNAR 2006:1 Förenklat årsbokslut (K1)', 196, y + 10, { align: 'right' });
  y += 22;

  const rad = (r: { rad: string; namn: string }) => `${r.rad.padEnd(4)} ${r.namn}`;
  const sida = () => { if (y > 262) { doc.addPage(); y = 14; } };

  y = drawSectionHeader(doc, 'Resultaträkning', y);
  for (const r of data.resultat) {
    sida();
    y = drawTableRow(doc, rad(r), kr(r.intakt ? r.belopp : -r.belopp), y);
  }
  y = drawTotalRow(doc, 'R11  Bokfört resultat', kr(data.bokfortResultat), y + 1,
    data.bokfortResultat >= 0 ? EMERALD : MINUS);

  y += 8;
  sida();
  y = drawSectionHeader(doc, 'Balansräkning per ' + `${data.ar}-12-31`, y);
  y = drawTableRow(doc, 'Tillgångar', '', y, { bold: true, shade: true });
  for (const r of data.tillgangar) { sida(); y = drawTableRow(doc, rad(r), kr(r.belopp), y); }
  y = drawTotalRow(doc, 'Summa tillgångar', kr(data.summaTillgangar), y + 1);

  y += 4;
  sida();
  y = drawTableRow(doc, 'Eget kapital och skulder', '', y, { bold: true, shade: true });
  y = drawTableRow(doc, rad({ rad: 'B10', namn: 'Eget kapital' }), kr(data.egetKapital), y);
  for (const r of data.skulder) { sida(); y = drawTableRow(doc, rad(r), kr(r.belopp), y); }
  y = drawTotalRow(doc, 'Summa eget kapital och skulder',
    kr(data.egetKapital + data.skulder.reduce((s, r) => s + r.belopp, 0)), y + 1);

  // Underskriften — årsbokslutet ska dateras och skrivas under av näringsidkaren
  if (y > 240) { doc.addPage(); y = 14; }
  y += 18;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.setDrawColor(148, 163, 184);
  doc.line(14, y, 90, y);
  doc.line(110, y, 196, y);
  doc.text('Ort och datum', 14, y + 5);
  doc.text(`Namnteckning, ${data.namn || 'näringsidkaren'}`, 110, y + 5);

  y += 16;
  doc.setFontSize(7.5);
  doc.setTextColor(...SLATE_400);
  doc.text('Årsbokslutet har upprättats med biträde av Enkla Bokslut (Sethapp Innovation AB, 559555-3586).', 14, y);

  drawFooter(doc);
  return doc;
}
