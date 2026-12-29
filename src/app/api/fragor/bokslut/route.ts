import { NextRequest, NextResponse } from 'next/server';
import { fragornasKund } from '@/lib/kundfragor/lank';
import { createServerClient } from '@/lib/supabase-server';
import { kundensBokslutsfragor, sparaBokslutssvar } from '@/lib/bokslut/svar';
import { Svarsfel } from '@/lib/bokslut/typer';

/**
 * Kundens frågor inför bokslutet (app.enklabokslut.se/fragor/bokslut), för den
 * inloggade eller den som kom via länken i mejlet. Ligger under /api/fragor
 * för att länkens kaka bara gäller där.
 *
 *   GET                frågorna med svaren hittills
 *   POST { id, svar }  sparar ett svar
 */
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const userId = await fragornasKund(request);
  if (!userId) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  try {
    // kund skiljer kundens påbörjade svar från andras i samma webbläsare
    return NextResponse.json({ kund: userId.slice(0, 8), ...await kundensBokslutsfragor(createServerClient(), userId) });
  } catch (err) {
    console.error('[fragor/bokslut]', err);
    return NextResponse.json({ error: 'Frågorna gick inte att hämta. Försök igen om en stund.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const userId = await fragornasKund(request);
  if (!userId) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || !body.svar) return NextResponse.json({ error: 'Svaret saknas.' }, { status: 400 });
  try {
    await sparaBokslutssvar(createServerClient(), userId, body.id, body.svar);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof Svarsfel) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error('[fragor/bokslut]', err);
    return NextResponse.json({ error: 'Svaret gick inte att spara. Försök igen om en stund.' }, { status: 500 });
  }
}
