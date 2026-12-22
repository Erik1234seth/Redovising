import { NextRequest, NextResponse } from 'next/server';
import { fragornasKund } from '@/lib/kundfragor/lank';
import { createServerClient } from '@/lib/supabase-server';
import { Svarsfel, antalObesvarade, kundensFragor, sparaSvar } from '@/lib/kundfragor/svar';

/**
 * Kundens frågor (app.enklabokslut.se/fragor), för den inloggade eller den som
 * kom via länken i mejlet (@/lib/kundfragor/lank).
 *
 *   GET            frågorna med köpen och länkar till underlagen
 *   GET ?antal=1   bara hur många som är obesvarade, till startsidan och menyn
 *   POST { id, svar }  sparar ett svar; köpen konteras om av sig själva efteråt
 */
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const userId = await fragornasKund(request);
  if (!userId) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const supabase = createServerClient();
  try {
    if (request.nextUrl.searchParams.get('antal')) return NextResponse.json({ antal: await antalObesvarade(supabase, userId) });
    return NextResponse.json({ fragor: await kundensFragor(supabase, userId) });
  } catch (err) {
    console.error('[fragor]', err);
    return NextResponse.json({ error: 'Frågorna gick inte att hämta. Försök igen om en stund.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const userId = await fragornasKund(request);
  if (!userId) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id) || !body.svar) return NextResponse.json({ error: 'Svaret saknas.' }, { status: 400 });
  try {
    return NextResponse.json(await sparaSvar(createServerClient(), userId, body.id, body.svar));
  } catch (err) {
    if (err instanceof Svarsfel) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error('[fragor]', err);
    return NextResponse.json({ error: 'Svaret gick inte att spara. Försök igen om en stund.' }, { status: 500 });
  }
}
