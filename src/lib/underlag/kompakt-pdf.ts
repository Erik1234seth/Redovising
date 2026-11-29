import type { PDFDocument as PdfDok } from 'pdf-lib';

/**
 * Gör en PDF mer kompakt innan den skickas till AI:n i Flöde.
 *
 * Skannerappar (QuickScan m.fl.) lägger varje foto på en sida lika stor som
 * fotot i pixlar: 1 px blir 1 punkt, så sidan blir 1459 × 2100 punkter —
 * sex gånger en A4 till ytan. OpenAI ritar varje PDF-sida som en bild efter
 * sidans storlek, och då blir en sådan sida 10 000–14 000 tokens. Sammi
 * Karlssons sex skanningar (96 sidor) blev 962 000 tokens och gick över
 * modellens fönster, fast Flöde räknade med 3 500 per sida (2026-11-29).
 *
 * Två saker görs, och innehållet i övrigt lämnas orört (textlagret från
 * skannerns OCR följer med):
 *  1. Sidor större än MAL_YTA skalas ner till den ytan, med samma form. Ytan
 *     och inte längsta sidan, så att smala kvitton inte blir små. Bilderna i
 *     sidan behåller sin upplösning, så en människa kan zooma som förut.
 *     Prövat 2026-11-29 på Sammis kvitton och en elfaktura: modellen läste
 *     allt rätt ner till 12,5 % av en A4 — även utan textlager — och tappade
 *     uppgifter först vid 6 %. 25 % ger dubbel marginal: ~1 500 tokens per
 *     sida i stället för ~4 000 vid A4 och ~10 000 i skannerns format.
 *  2. JPEG-bilder större än BILD_MAX_PX räknas om till den storleken. Det
 *     ändrar inte tokens men gör filen mindre, så att fler får plats i ett
 *     anrop (högst 50 MB filer) och uppladdningen går fortare.
 *
 * Går något fel skickas originalet — en otymplig fil är bättre än ingen.
 */

/** En A4 i punkter. */
export const A4_YTA = 595 * 842;
/** Sidornas yta efter nedskalningen: en fjärdedels A4, ungefär en A6. */
export const MAL_YTA = A4_YTA / 4;
/** Sidor upp till så här mycket större än MAL_YTA lämnas som de är — vinsten är för liten. */
const TOLERANS = 1.25;
/** Längsta sidan på en bild i PDF:en. Som för foton i Flöde, med lite marginal för täta kontoutdrag. */
const BILD_MAX_PX = 2000;
/** Bilder mindre än så räknas inte om — vinsten är för liten. */
const MIN_BILD_BYTE = 300 * 1024;

/** Skalan som ger sidan MAL_YTA, eller 1 om den redan är så liten. */
export function sidskala(bredd: number, hojd: number): number {
  const yta = bredd * hojd;
  return yta > MAL_YTA * TOLERANS ? Math.sqrt(MAL_YTA / yta) : 1;
}

/**
 * Ungefär så många tokens en PDF-sida blir hos OpenAI: en fast del plus en del
 * som växer med ytan. Uppmätt 2026-11-29 med textlager: ~1 000 vid 12,5 % av
 * en A4, ~1 500 vid 25 %, 3 600–4 400 vid en hel A4. Räknat lite högt.
 */
export function sidTokens(bredd: number, hojd: number): number {
  return Math.ceil(900 + 3_600 * ((bredd * hojd) / A4_YTA));
}

/** Uppskattade tokens för hela PDF:en. */
export function pdfTokens(pdf: PdfDok): number {
  return pdf.getPages().reduce((s, p) => {
    const { width, height } = p.getCropBox();
    return s + sidTokens(width, height);
  }, 0);
}

export interface KompaktPdf {
  bytes: Buffer;
  sidor: number;
  /** Uppskattade tokens hos OpenAI, efter nedskalningen. */
  tokens: number;
  /** Vad som gjordes, för loggen. Tom när filen skickas som den är. */
  andrat: string[];
}

/** Räknar om stora JPEG-bilder i PDF:en på plats. Svarar med antalet. */
async function krympBilder(pdf: PdfDok): Promise<number> {
  const { PDFName, PDFNumber, PDFRawStream } = await import('pdf-lib');
  const sharp = (await import('sharp')).default;
  let antal = 0;
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    // Bara rena JPEG-bilder: andra filter och Decode-tabeller kräver mer än vi vinner
    if (d.get(PDFName.of('Filter')) !== PDFName.of('DCTDecode') || d.has(PDFName.of('Decode'))) continue;
    if (obj.contents.length < MIN_BILD_BYTE) continue;
    try {
      const bild = sharp(Buffer.from(obj.contents));
      const meta = await bild.metadata();
      // CMYK och annat än gråskala/RGB lämnas: färgrymden i PDF:en måste stämma med bilden
      if (!meta.width || !meta.height || (meta.channels !== 1 && meta.channels !== 3)) continue;
      const mindre = Math.max(meta.width, meta.height) > BILD_MAX_PX;
      let ut = bild.resize({ width: BILD_MAX_PX, height: BILD_MAX_PX, fit: 'inside', withoutEnlargement: true });
      if (meta.channels === 1) ut = ut.toColourspace('b-w');
      const { data, info } = await ut.jpeg({ quality: 80 }).toBuffer({ resolveWithObject: true });
      if (info.channels !== meta.channels) continue;
      // Utan nedskalning lönar sig bara en tydligt mindre fil
      if (data.length > obj.contents.length * (mindre ? 1 : 0.8)) continue;
      const dict = d.clone(pdf.context);
      dict.set(PDFName.of('Width'), PDFNumber.of(info.width));
      dict.set(PDFName.of('Height'), PDFNumber.of(info.height));
      dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
      const ny = PDFRawStream.of(dict, new Uint8Array(data));
      ny.updateDict();
      pdf.context.assign(ref, ny);
      antal++;
    } catch {
      // Bilden går inte att läsa om: den får vara kvar som den är
    }
  }
  return antal;
}

/**
 * PDF:en kompakt. Krypterade PDF:er hanteras inte här (de ritas om till
 * bilder i Flödes filkontroll, med sidskala för storleken).
 */
export async function kompaktPdf(bytes: Buffer): Promise<KompaktPdf> {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(new Uint8Array(bytes), { ignoreEncryption: true });
  const sidor = pdf.getPageCount();
  const orort = (): KompaktPdf => ({ bytes, sidor, tokens: pdfTokens(pdf), andrat: [] });
  if (pdf.isEncrypted) return orort();

  try {
    const andrat: string[] = [];
    let skalade = 0;
    for (const sida of pdf.getPages()) {
      const { width, height } = sida.getCropBox();
      const k = sidskala(width, height);
      if (k < 1) { sida.scale(k, k); skalade++; }
    }
    if (skalade) andrat.push(`${skalade} av ${sidor} sidor nedskalade`);
    const bilder = await krympBilder(pdf);
    if (bilder) andrat.push(`${bilder} bilder omräknade`);
    if (!andrat.length) return orort();

    const ny = Buffer.from(await pdf.save());
    // Kontroll: den nya filen går att öppna och har alla sidor
    const prov = await PDFDocument.load(new Uint8Array(ny));
    if (prov.getPageCount() !== sidor) throw new Error('sidor saknas efter omräkningen');
    return { bytes: ny, sidor, tokens: pdfTokens(prov), andrat: [...andrat, `${Math.round(bytes.length / 1024)} → ${Math.round(ny.length / 1024)} kB`] };
  } catch (err) {
    console.warn('[kompakt-pdf] kunde inte göra PDF:en kompakt, skickar originalet:', err instanceof Error ? err.message : err);
    const original = await PDFDocument.load(new Uint8Array(bytes), { ignoreEncryption: true });
    return { bytes, sidor, tokens: pdfTokens(original), andrat: [] };
  }
}
