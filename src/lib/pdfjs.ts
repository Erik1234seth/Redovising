import { resolve } from 'path';

/**
 * Öppnar en PDF med pdfjs så att den går att både läsa och rita, också på Vercel.
 * Kastar PasswordException när den kräver ett lösenord för att öppnas.
 *
 * Rutten som använder det här måste ha PDFJS i outputFileTracingIncludes
 * (next.config.ts), annars fattas filerna i produktion.
 */
export async function oppnaPdf(bytes: Buffer): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  // pdfjs laddar @napi-rs/canvas på ett sätt som Vercel inte ser, och utan den
  // går PDF:en inte att läsa (DOMMatrix is not defined). Importen här gör att
  // paketet följer med i funktionen.
  await import('@napi-rs/canvas');
  const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs'); // eslint-disable-line @typescript-eslint/no-explicit-any
  pdfjsLib.GlobalWorkerOptions.workerSrc = `file://${resolve(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')}`;
  // Många fakturor bär inte med sina typsnitt (Helvetica, Times), och skannade
  // PDF:er är ofta packade så att pdfjs behöver sina wasm-filer. Utan de här
  // mapparna blir sidan tom på Vercel.
  const hjalpfiler = (mapp: string) => `${resolve(process.cwd(), 'node_modules/pdfjs-dist', mapp).replace(/\\/g, '/')}/`;
  return pdfjsLib.getDocument({
    data: new Uint8Array(bytes), password: '',
    standardFontDataUrl: hjalpfiler('standard_fonts'), cMapUrl: hjalpfiler('cmaps'), wasmUrl: hjalpfiler('wasm'),
  }).promise;
}
