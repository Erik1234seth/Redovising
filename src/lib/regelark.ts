import { createHash } from 'node:crypto';
import type { Post, Slag } from './regelverk';

export const blad = {
  regel: { namn: 'Regler', rubriker: ['Regel-ID', 'Kategori', 'Gäller när', 'Regel', 'Regeltyp'] },
  konto: { namn: 'Konton', rubriker: ['Konto', 'Kontonamn', 'Beskrivning', 'Momsfält', 'NE', 'PS'] },
  leverantor: { namn: 'Leverantörer', rubriker: ['Leverantör', 'Organisationsnummer/VAT', 'Land', 'Instruktion till AI', 'Kopplade regler'] },
};

export const slag = Object.keys(blad) as Slag[];
export const rubrik = (s: Slag) => [...blad[s].rubriker, 'Synkstatus', 'Synk-ID'];

export function celler(p: Post): string[] {
  switch (p.slag) {
    case 'regel': return [p.nyckel, p.data.kategori, p.data.villkor, p.data.regel, p.data.typ];
    case 'konto': return [p.nyckel, p.data.namn, p.data.beskrivning, p.data.falt, p.data.ne, p.data.ps];
    case 'leverantor': return [p.data.namn, p.data.nummer, p.data.land, p.data.instruktion, p.data.regler.join(', ')];
  }
}

export function tillFalt(s: Slag, v: string[]) {
  switch (s) {
    case 'regel': return { kategori: v[1], villkor: v[2], regel: v[3], typ: v[4] };
    case 'konto': return { namn: v[1], beskrivning: v[2], falt: v[3], ne: v[4], ps: v[5] };
    case 'leverantor': return { namn: v[0], nummer: v[1], land: v[2], instruktion: v[3], regler: v[4] };
  }
}

// Jämför innehåll, inte klockslag. Nyckeln följer med vid sortering, även för leverantörer utan org.nr.
export const version = (v: string[]) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function synkad(p: Post) {
  const v = celler(p);
  return [...v, 'Synkad', p.nyckel + ':' + version(v)];
}

export function riktning(v: string[], post: Post | undefined, bas: string) {
  const ark = version(v);
  if (!post) return ark === bas ? 'borttagen' : 'konflikt';
  const db = version(celler(post));
  if (ark === db) return 'lika';
  if (ark === bas) return 'export';
  if (db === bas) return 'import';
  return 'konflikt';
}
