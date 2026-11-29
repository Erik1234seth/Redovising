import { arZip } from './filtyp';

/**
 * Uppladdning av underlag från adminpanelen, i webbläsaren. Delas av Flöde och
 * personkortet.
 *
 * Varje fil går rakt till lagringen med en engångslänk (prepare → PUT →
 * confirm), så Vercels gräns på 4,5 MB gäller inte. En fil som inte går att
 * ladda upp stoppar inte de andra; felen samlas och visas efteråt.
 *
 * Zip-arkiv packas upp här i webbläsaren, och filerna i dem laddas upp en och
 * en, som om de dragits in var för sig. Kunder skickar ofta en hel mapp med
 * kvitton som ett arkiv på flera hundra filer och långt över 50 MB, och det
 * klarar varken lagringen (50 MB per fil) eller servern (200 filer och fem
 * minuter per arkiv, zip.ts). Arkiv i arkivet laddas upp som de är och packas
 * upp av servern. Mejlade arkiv packas fortfarande upp av servern.
 */

export const MAX_FIL_BYTES = 50 * 1024 * 1024; // bucketens gräns
/** Filer som laddas upp samtidigt — ett arkiv kan ha flera hundra. */
const SAMTIDIGA = 4;

/** Skräp som datorer lägger i arkiv utan att någon bett om det — samma som zip.ts. */
const SKRAP = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._)/i;

const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  heic: 'image/heic', gif: 'image/gif', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip', eml: 'message/rfc822',
};
const mimeFor = (namn: string) => MIME[namn.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

export interface Agare {
  profileId?: string | null;
  email?: string | null;
  /** Till personkortets arkiv: sparas utan att bli underlag för bokföringen. */
  arkiv?: boolean;
}

/** En fil att ladda upp. Filer ur ett arkiv packas upp först när det är deras tur. */
interface Jobb { namn: string; hamta: () => Promise<Blob> }

/** Filnamnet utan mappar, utom när två filer annars skulle heta likadant — som zip.ts. */
function platta(namn: string[]): string[] {
  const bas = namn.map((n) => n.split('/').pop() || n);
  return bas.map((b, i) => (bas.indexOf(b) !== i || bas.lastIndexOf(b) !== i ? namn[i].replace(/\//g, ' – ') : b));
}

/** Ett arkiv blir en lista filer att ladda upp var för sig. */
async function packaUpp(fil: File): Promise<Jobb[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(fil);
  const poster = Object.values(zip.files).filter((e) => !e.dir && !SKRAP.test(e.name));
  const namn = platta(poster.map((e) => e.name));
  return poster.map((e, i) => ({ namn: namn[i], hamta: () => e.async('blob') }));
}

/**
 * Laddar upp filerna åt en kund. `visa` får en rad om vad som pågår.
 * Svarar med id:na på de nya underlagen och ett fel per fil som inte kom fram.
 */
export async function laddaUppUnderlag(
  files: File[],
  agare: Agare,
  visa: (text: string) => void = () => {},
): Promise<{ ids: string[]; fel: string[] }> {
  const ids: string[] = [];
  const fel: string[] = [];

  const jobb: Jobb[] = [];
  for (const file of files) {
    if (arZip(file.name, file.type || null) && !agare.arkiv) {
      visa(`Packar upp ${file.name}`);
      try {
        const filer = await packaUpp(file);
        if (!filer.length) fel.push(`${file.name}: arkivet är tomt`);
        jobb.push(...filer);
      } catch (err) {
        fel.push(`${file.name} gick inte att packa upp: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      jobb.push({ namn: file.name, hamta: async () => file });
    }
  }

  let nasta = 0;
  let klara = 0;
  async function ladda(j: Jobb) {
    try {
      const blob = await j.hamta();
      if (!blob.size) throw new Error(`${j.namn} är tom`);
      if (blob.size > MAX_FIL_BYTES) throw new Error(`${j.namn} är större än 50 MB`);
      const mimeType = (blob instanceof File && blob.type) || mimeFor(j.namn);
      const meta = { ...agare, fileName: j.namn, size: blob.size, mimeType };
      const post = async (action: 'prepare' | 'confirm', extra: object = {}) => {
        const res = await fetch('/api/admin/underlag/upload', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, ...meta, ...extra }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `${j.namn} kunde inte laddas upp`);
        return data;
      };
      const { path, signedUrl } = await post('prepare');
      const put = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: blob });
      if (!put.ok) throw new Error(`${j.namn} kom inte fram till lagringen (${put.status})`);
      const { id } = await post('confirm', { path });
      ids.push(id);
    } catch (err) {
      fel.push(err instanceof Error ? err.message : `${j.namn} kunde inte laddas upp`);
    }
    klara++;
    visa(jobb.length > 1 ? `${j.namn} (${klara}/${jobb.length})` : j.namn);
  }
  visa(jobb.length > 1 ? `${jobb[0].namn} (0/${jobb.length})` : jobb[0]?.namn ?? '');
  // Några åt gången; var och en tar nästa fil i kön när den är klar
  await Promise.all(Array.from({ length: Math.min(SAMTIDIGA, jobb.length) }, async () => {
    while (nasta < jobb.length) await ladda(jobb[nasta++]);
  }));
  return { ids, fel };
}

/** Felen som en text att visa: alla, en per rad, med hur många som gick bra. */
export function felText(fel: string[], klara: number): string {
  if (!fel.length) return '';
  const huvud = fel.length === 1 ? '1 fil kom inte fram' : `${fel.length} filer kom inte fram`;
  return `${huvud}${klara ? ` (${klara} laddades upp)` : ''}:\n${fel.join('\n')}`;
}
