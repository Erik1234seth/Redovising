import type { SupabaseClient } from '@supabase/supabase-js';
import { embedTexter } from '@/lib/inmail/retrieve';
import { hamtaRegelverk, type Post, type Slag } from '@/lib/regelverk';

/**
 * Söker i byråns regelverk (regler, konton och leverantörer på
 * /admin/regelverk) efter det som hör till en fråga. Läses ur databasen vid
 * varje sökning, så en ändrad regel gäller direkt. Vektorerna sparas bara i
 * minnet: hela regelverket är ett par hundra korta texter.
 */

/** Den större modellen hittar rätt regel klart oftare på svenska än den som K1 och mejlen är sökbara med. */
const MODELL = 'text-embedding-3-large';

const vektorer = new Map<string, { andradAt: string; vektor: number[] }>();
const nyckelTill = (p: Post) => `${p.slag}:${p.nyckel}`;

function somText(p: Post): string {
  if (p.slag === 'regel') return `Regel ${p.nyckel} (${p.data.kategori}, ${p.data.typ.toLowerCase()}). Gäller: ${p.data.villkor}\n${p.data.regel}`;
  if (p.slag === 'konto') return `Konto ${p.nyckel} ${p.data.namn}: ${p.data.beskrivning}`;
  return `Leverantör ${p.data.namn} (${[p.data.nummer, p.data.land].filter(Boolean).join(', ')}): ${p.data.instruktion}`;
}

/** OpenAIs vektorer har längden 1, så skalärprodukten är likheten. */
const likhet = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Regler, konton och leverantörer får egna platser, annars tränger kontona undan reglerna. */
const ANTAL: Record<Slag, number> = { regel: 7, konto: 4, leverantor: 2 };
/** Mätt på vanliga kundfrågor: det som hör till frågan ligger över 0,45, prat om annat under 0,36. */
const TROSKEL = 0.38;

export async function sokRegelverk(
  supabase: SupabaseClient, fraga: string, troskel = TROSKEL,
): Promise<{ slag: Slag; text: string; likhet: number }[]> {
  const poster = await hamtaRegelverk(supabase);
  const nya = poster.filter((p) => vektorer.get(nyckelTill(p))?.andradAt !== p.andradAt);
  const [vektor, ...inbaddade] = await embedTexter([fraga, ...nya.map(somText)], MODELL);
  nya.forEach((p, i) => vektorer.set(nyckelTill(p), { andradAt: p.andradAt, vektor: inbaddade[i] }));

  const traffar = poster
    .map((p) => ({ slag: p.slag, text: somText(p), likhet: likhet(vektor, vektorer.get(nyckelTill(p))!.vektor) }))
    .filter((t) => t.likhet >= troskel)
    .sort((a, b) => b.likhet - a.likhet);
  return (['regel', 'konto', 'leverantor'] as const).flatMap((slag) => traffar.filter((t) => t.slag === slag).slice(0, ANTAL[slag]));
}
