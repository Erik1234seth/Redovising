import { createHmac, timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';

/**
 * Den personliga länken i frågemejlet: kunden svarar utan att logga in.
 *
 * Nyckeln i länken är kundens id och sista giltighetsdag, signerade av
 * servern. Den ger bara tillgång till /api/fragor: de skickade frågorna,
 * filerna bakom dem och svaren. Inget annat i appen.
 *
 * Länken går till app/f/[nyckel], som lägger nyckeln i en kaka och skickar
 * vidare till /fragor. Nyckeln står alltså aldrig i adressen på en sida där
 * Google- och Meta-taggarna läser den.
 */

export const LANK_KAKA = 'eb_fragor';
export const LANK_DAGAR = 30;

const signera = (data: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`fragelank:1:${data}`).digest('base64url');

/** Länken till kundens frågor, giltig i LANK_DAGAR dagar. Med `till` öppnas frågorna inför bokslutet i stället. */
export function personligLank(userId: string, till?: 'bokslut'): string {
  const slut = Buffer.alloc(4);
  slut.writeUInt32BE(Math.floor(Date.now() / 1000) + LANK_DAGAR * 86_400);
  const data = Buffer.concat([Buffer.from(userId.replace(/-/g, ''), 'hex'), slut]).toString('base64url');
  const bas = process.env.NODE_ENV === 'production' ? 'https://app.enklabokslut.se' : 'http://app.localhost:3000';
  return `${bas}/f/${data}.${signera(data)}${till ? `?till=${till}` : ''}`;
}

/** Kunden bakom nyckeln och hur länge den gäller till, eller null när den är fel eller för gammal. */
export function lasNyckel(nyckel: string | undefined): { userId: string; sekunderKvar: number } | null {
  const [data, signatur, ...mer] = (nyckel ?? '').split('.');
  if (!data || !signatur || mer.length) return null;
  const [a, b] = [Buffer.from(signatur), Buffer.from(signera(data))];
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const buf = Buffer.from(data, 'base64url');
  if (buf.length !== 20) return null;
  const sekunderKvar = buf.readUInt32BE(16) - Math.floor(Date.now() / 1000);
  if (sekunderKvar <= 0) return null;
  return { userId: buf.toString('hex', 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), sekunderKvar };
}

/** Kundens id bakom ett anrop från frågesidan: den inloggade, annars den som kom via länken. */
export async function fragornasKund(request: NextRequest): Promise<string | null> {
  if (request.headers.get('authorization')) return (await userFromRequest(request))?.id ?? null;
  return lasNyckel(request.cookies.get(LANK_KAKA)?.value)?.userId ?? null;
}
