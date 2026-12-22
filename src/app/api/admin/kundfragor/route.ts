import { NextRequest, NextResponse, after } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { rensaAlternativ, rensaInaktuella } from '@/lib/kundfragor/skriv';
import { pdfBilder } from '@/lib/kundfragor/pdfbilder';
import { behandlaSvar, lasFiler, lasKop, vackSvaren } from '@/lib/kundfragor/svar';
import { forhandsvisa, skickaFragor } from '@/lib/kundfragor/utskick';
import type { Fragetyp } from '@/lib/kundfragor/typer';

/**
 * Frågorna till kunden, i Flöde (@/lib/kundfragor).
 *
 *   GET ?userId=   förslagen, de skickade, svaren och äldre köp AI:n valde att inte fråga om
 *   GET ?userId=&visa=kund   mejlet och frågorna som kunden får dem, för förhandsvisningen
 *   GET ?userId=&fil=        en PDF:s sidor som bilder, till förhandsvisningen
 *   POST           { userId, action }: skicka (mejlar kunden), behandla (bokför svaren nu)
 *   PATCH          ändra ett förslag. En hoppad fråga blir ett förslag när den får en text.
 *   DELETE ?id=    ta bort frågan. Är den skickad försvinner den hos kunden också.
 */
export const maxDuration = 800;

function fel(err: unknown, status = 500) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[admin/kundfragor]', message);
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId');
  if (!userId) return fel('userId saknas', 400);
  const supabase = createServerClient();
  try {
    if (request.nextUrl.searchParams.get('visa') === 'kund') return NextResponse.json(await forhandsvisa(supabase, userId));
    const fil = request.nextUrl.searchParams.get('fil');
    if (fil) return NextResponse.json({ bilder: (await pdfBilder(supabase, userId, fil)) ?? [] });
    const alla = await rensaInaktuella(supabase, userId);
    const manad = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const fragor = alla.filter((f) => ['forslag', 'skickad', 'hoppad'].includes(f.status) || (f.status === 'besvarad' && (f.besvarad_at ?? '') > manad));
    const [kop, filer, { data: utskick, error }] = await Promise.all([
      lasKop(supabase, userId, fragor.flatMap((f) => f.transaktion_ids)),
      lasFiler(supabase, userId, fragor.flatMap((f) => f.underlag_ids)),
      supabase.from('kundfrage_utskick').select('skickad_at, till_email, paminnelser, paminnelse_at, fel').eq('user_id', userId).maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    return NextResponse.json({ fragor, kop: Object.fromEntries(kop), filer: Object.fromEntries(filer), utskick });
  } catch (err) {
    return fel(err);
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { userId?: string; action?: string };
  if (!body.userId) return fel('userId saknas', 400);
  const supabase = createServerClient();
  const userId = body.userId;
  try {
    if (body.action === 'skicka') return NextResponse.json(await skickaFragor(supabase, userId));
    if (body.action === 'behandla') {
      const { error } = await supabase.from('kundfragor').update({ behandlad_at: null, behandling_fel: null, forsok: 0, korning: null })
        .eq('user_id', userId).eq('status', 'besvarad').not('behandling_fel', 'is', null);
      if (error) throw new Error(error.message);
      after(async () => {
        try {
          const r = await behandlaSvar(supabase, userId);
          if (r.igenOm !== null) await vackSvaren(userId, r.igenOm);
        } catch (err) {
          console.error('[admin/kundfragor] behandla:', err instanceof Error ? err.message : err);
        }
      });
      return NextResponse.json({ ok: true });
    }
    return fel('Okänd åtgärd', 400);
  } catch (err) {
    return fel(err);
  }
}

const TYPER: Fragetyp[] = ['val', 'text', 'datum', 'fil'];

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { id?: string; fraga?: string; forklaring?: string; typ?: Fragetyp; alternativ?: unknown; generell?: boolean };
  if (!body.id) return fel('id saknas', 400);
  const fraga = body.fraga?.trim().slice(0, 500);
  if (!fraga) return fel('Frågan behöver en text', 400);
  if (!body.typ || !TYPER.includes(body.typ)) return fel('Okänd sorts svar', 400);
  const alternativ = body.typ === 'val' ? rensaAlternativ(body.alternativ) : [];
  if (body.typ === 'val' && alternativ.length < 2) return fel('Skriv minst två olika alternativ', 400);
  const { data, error } = await createServerClient().from('kundfragor').update({
    fraga, forklaring: body.forklaring?.trim().slice(0, 500) || null, typ: body.typ, alternativ,
    generell: body.generell === true && (body.typ === 'val' || body.typ === 'text'), status: 'forslag', updated_at: new Date().toISOString(),
  }).eq('id', body.id).in('status', ['forslag', 'hoppad']).select('id');
  if (error) return fel(error.message);
  if (!data?.length) return fel('Frågan går inte att ändra längre', 409);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id');
  if (!id) return fel('id saknas', 400);
  const { data, error } = await createServerClient().from('kundfragor').update({ status: 'borttagen', updated_at: new Date().toISOString() })
    .eq('id', id).in('status', ['forslag', 'skickad', 'hoppad']).select('id');
  if (error) return fel(error.message);
  if (!data?.length) return fel('Frågan är redan besvarad eller borta', 409);
  return NextResponse.json({ ok: true });
}
