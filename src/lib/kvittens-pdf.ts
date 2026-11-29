import { resolve } from 'path';

/** Läser PDF:en på servern. Tolkningen ligger i ./kvittens, som också används i webbläsaren. */

/** PDF:ens text, en rad per rad på sidan. Långa mellanrum blir tabbar, så att kolumnerna går att skilja åt. */
export async function pdfRader(buffer: Buffer): Promise<string[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = `file://${resolve(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')}`;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const ut: string[] = [];
  try {
    for (let s = 1; s <= Math.min(pdf.numPages, 5); s++) {
      const sida = await pdf.getPage(s);
      const { items } = await sida.getTextContent();
      const rader = new Map<number, { x: number; w: number; s: string }[]>();
      for (const it of items as { str?: string; transform: number[]; width: number }[]) {
        if (!it.str?.trim()) continue;
        const y = Math.round(it.transform[5]);
        const nyckel = [...rader.keys()].find((z) => Math.abs(z - y) <= 2) ?? y;
        if (!rader.has(nyckel)) rader.set(nyckel, []);
        rader.get(nyckel)!.push({ x: it.transform[4], w: it.width, s: it.str });
      }
      for (const [, delar] of [...rader.entries()].sort((a, b) => b[0] - a[0])) {
        delar.sort((a, b) => a.x - b.x);
        let rad = '';
        let slut: number | null = null;
        for (const d of delar) {
          if (slut !== null) rad += d.x - slut > 6 ? '\t' : rad.endsWith(' ') || d.s.startsWith(' ') ? '' : ' ';
          rad += d.s;
          slut = d.x + d.w;
        }
        ut.push(rad.replace(/ +/g, ' ').trim());
      }
    }
  } finally {
    await pdf.destroy?.();
  }
  return ut;
}
