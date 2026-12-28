import { NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { skickadFaktura } from '@/lib/avgift/egen-faktura';
import { fakturaMejl, fakturaPdf, lasFaktura } from '@/lib/fakturor/faktura';
import { skickaFakturaMejl } from '@/lib/fakturor/mejl';
import { createServerClient } from '@/lib/supabase-server';

/** Mobilappen mejlar en av kundens egna fakturor. POST { id, to } → { ok } */
export const maxDuration = 60;

export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const body = await request.json().catch(() => null) as { id?: unknown; to?: unknown } | null;
  const to = typeof body?.to === 'string' ? body.to.trim() : '';
  if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) return NextResponse.json({ error: 'Fakturan saknas' }, { status: 400 });
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to) || to.length > 200) return NextResponse.json({ error: 'Mejladressen stämmer inte.' }, { status: 400 });
  try {
    const f = await lasFaktura(createServerClient(), user.id, body.id);
    if (!f) return NextResponse.json({ error: 'Fakturan finns inte längre.' }, { status: 404 });
    await skickaFakturaMejl(fakturaMejl(f, to), await fakturaPdf(f));
    // Årsavgiften: skickar vi fakturan själva läggs den in i kundens bokföring
    await skickadFaktura(createServerClient(), user.id, body.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[fakturor/skicka]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Det gick inte att skicka. Försök igen om en stund.' }, { status: 502 });
  }
}
