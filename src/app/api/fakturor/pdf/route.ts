import { createHmac, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { fakturaPdf, filnamn, lasFaktura } from '@/lib/fakturor/faktura';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Fakturan som PDF till mobilappen, i två steg: telefonens webbläsare som visar
 * PDF:en kan inte skicka med inloggningen.
 *
 * GET ?id=…      (inloggad) → { url }, en signerad länk som gäller i tio minuter
 * GET ?nyckel=…  → PDF:en
 */
export const maxDuration = 60;

const GILTIG_S = 10 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const signera = (data: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`fakturapdf:1:${data}`).digest('base64url');

function lasNyckel(nyckel: string): { userId: string; id: string } | null {
  const [userId, id, slut, signatur, ...mer] = nyckel.split('.');
  if (!signatur || mer.length) return null;
  const [a, b] = [Buffer.from(signatur), Buffer.from(signera(`${userId}.${id}.${slut}`))];
  if (a.length !== b.length || !timingSafeEqual(a, b) || Number(slut) < Date.now() / 1000) return null;
  return { userId, id };
}

export async function GET(request: NextRequest) {
  const nyckel = request.nextUrl.searchParams.get('nyckel');
  try {
    if (!nyckel) {
      const user = await userFromRequest(request);
      if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
      const id = request.nextUrl.searchParams.get('id') ?? '';
      if (!UUID.test(id) || !await lasFaktura(createServerClient(), user.id, id)) return NextResponse.json({ error: 'Fakturan finns inte längre.' }, { status: 404 });
      const data = `${user.id}.${id}.${Math.floor(Date.now() / 1000) + GILTIG_S}`;
      return NextResponse.json({ url: `${request.nextUrl.origin}/api/fakturor/pdf?nyckel=${data}.${signera(data)}` });
    }
    const k = lasNyckel(nyckel);
    if (!k) return new NextResponse('Länken har gått ut. Öppna fakturan i appen igen.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    const f = await lasFaktura(createServerClient(), k.userId, k.id);
    if (!f) return new NextResponse('Fakturan finns inte längre.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    const namn = filnamn(f).replace(/[^A-Za-z0-9._-]/g, '_');
    return new NextResponse(new Uint8Array(await fakturaPdf(f)), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${namn}.pdf"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
    });
  } catch (err) {
    console.error('[fakturor/pdf]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Det gick inte att visa fakturan. Försök igen.' }, { status: 500 });
  }
}
