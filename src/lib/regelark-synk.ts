import type { SupabaseClient } from '@supabase/supabase-js';
import { hamtaRegelverk, nastaRegelId, Regelverksfel, sparaPost, type Post, type Slag } from './regelverk';
import { blad, riktning, slag, synkad, tillFalt, version } from './regelark';
import { googleArk, type Ark } from './regelark-google';

const id = (rad: string[]) => rad.at(-1)!.split(':')[0];
const nyckelOK = (s: Slag, n: string) => ({
  regel: /^LÖP-\d{3}$/, konto: /^[1-8]\d{3}$/, leverantor: /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i,
})[s].test(n);

type Spara = (s: Slag, n: string, v: string[], post?: Post) => Promise<void>;

// Nya poster får ett beständigt ID i arket före INSERT. Vid avbrott kan samma
// rad därför försökas igen utan att skapa en ny regel eller leverantör.
async function reservera(db: SupabaseClient, ark: Ark) {
  let ny = false;
  for (const s of slag) {
    for (const [i, rad] of ark[s].rader.entries()) {
      if (!i || ark[s].ogiltiga?.includes(i)) continue;
      if (id(rad) || rad.at(-2)?.trim().toUpperCase() !== 'NY') continue;
      if (s === 'regel' && rad[0]) continue;
      const n = s === 'regel' ? await nastaRegelId(db) : s === 'konto' ? rad[0] : crypto.randomUUID();
      if (!nyckelOK(s, n) || ark[s].rader.some(r => id(r) === n)) continue;
      if (s === 'regel') rad[0] = n;
      rad[rad.length - 1] = n + ':ny';
      ny = true;
      if (s === 'regel') break; // nästa lediga nummer blir känt först efter INSERT
    }
  }
  return ny;
}

export async function jamka(ark: Ark, poster: Post[], spara: Spara) {
  let tillDatabas = 0, tillArk = 0, fel = 0;
  let antal = poster.length;
  if (antal >= 1000) throw new Error('Regelverket kan vara ofullständigt');
  for (const s of slag) {
    const { rader } = ark[s];
    const kvar = new Map(poster.filter(p => p.slag === s).map(p => [p.nyckel, p]));
    const antalId = new Map<string, number>();
    for (const rad of rader.slice(1)) antalId.set(id(rad), (antalId.get(id(rad)) ?? 0) + 1);
    const status = blad[s].rubriker.length;
    for (let i = 1; i < rader.length; i++) {
      const rad = rader[i];
      if (!rad.some(Boolean)) continue;
      const v = rad.slice(0, status);
      const n = id(rad);
      const bas = rad[status + 1].slice(n.length + 1);
      const post = kvar.get(n);
      kvar.delete(n);
      const varna = (text: string) => { rad[status] = text; fel++; };
      if (ark[s].ogiltiga?.includes(i)) {
        varna('Använd text eller nummer utan formler.'); continue;
      }
      if (!n) {
        if (rad[status].trim().toUpperCase() === 'NY' && s === 'regel' && !v[0]) { fel++; continue; }
        varna('Ny post? Kontrollera ID och skriv NY här.'); continue;
      }
      if (!nyckelOK(s, n) || (s !== 'leverantor' && n !== v[0]) || antalId.get(n) !== 1 ||
          !(bas === 'ny' || /^[a-f0-9]{64}$/.test(bas))) {
        varna('Kontrollera ID och dubbletter'); continue;
      }
      const val = riktning(v, post, bas);
      if (post && (val === 'export' || val === 'lika' || rad[status].trim().toUpperCase() === 'HÄMTA')) {
        rader[i] = synkad(post);
        if (val !== 'lika') tillArk++;
      } else if (val === 'borttagen') {
        rad[status] = 'Borttagen i admin';
      } else if (val === 'import' || (bas === 'ny' && !post)) {
        try {
          if (!post && antal >= 999) throw new Regelverksfel('Regelverket är fullt');
          await spara(s, n, v, post);
          if (!post) antal++;
          tillDatabas++;
          rad[status] = 'Synkad';
          rad[status + 1] = n + ':' + version(v);
        } catch (e) {
          if (!(e instanceof Regelverksfel)) throw e;
          varna(e.message);
        }
      } else {
        varna(post ? 'Konflikt. Jämför med admin. Skriv HÄMTA för att använda admin.' : 'Konflikt. Borttagen i admin.');
      }
    }
    for (const p of kvar.values()) {
      rader.push(synkad(p));
      tillArk++;
    }
  }
  return { tillDatabas, tillArk, fel };
}

export async function synkaRegelverk(db: SupabaseClient) {
  const lasTill = new Date(Date.now() + 90000).toISOString();
  const las = await db.from('regelverk_synk').update({ last_till: lasTill }).eq('id', true)
    .lt('last_till', new Date().toISOString()).select('id');
  if (las.error) throw new Error('Kunde inte låsa synkningen');
  if (!las.data.length) return { upptagen: true };
  let status: { klar_at?: string; fel: string | null } = { fel: 'Synkningen misslyckades. Nytt försök görs automatiskt.' };
  try {
    const google = googleArk();
    let fore = await google.las();
    const efter = structuredClone(fore);
    if (await reservera(db, efter)) {
      await google.skriv(fore, efter);
      fore = structuredClone(efter);
    }
    const poster = await hamtaRegelverk(db);
    const resultat = await jamka(efter, poster, async (s, n, v, post) => {
      await sparaPost(db, s, n, tillFalt(s, v), post?.andradAt ?? null, post ? undefined : n);
    });
    await google.skriv(fore, efter);
    status = { klar_at: new Date().toISOString(), fel: resultat.fel ? 'Kontrollera Synkstatus i Google Sheets (' + resultat.fel + ' rader).' : null };
    return resultat;
  } finally {
    const { error } = await db.from('regelverk_synk').update({ last_till: new Date().toISOString(), ...status }).eq('last_till', lasTill);
    if (error) console.error('[regelverk] Kunde inte uppdatera synkstatus');
  }
}
