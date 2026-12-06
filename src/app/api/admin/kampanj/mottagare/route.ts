import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { namnForst } from '@/lib/kampanj';

/**
 * Mottagarna i mejlutskicket, en rad per mottagare (/admin/kampanj).
 *
 * GET ?sok=&visa=&sida= → 50 i taget. sok matchar namn, mejl och ort (alla
 *                         ord måste finnas någonstans). visa är en status
 *                         eller oppnad/svarat.
 * POST ta-bort          → en mottagare som inte fått mejlet tas ur kön
 * POST lagg-tillbaka    → en borttagen läggs tillbaka i kön
 *
 * Borttagna står kvar som rader så att de inte läses in igen från en ny fil.
 */

const PER_SIDA = 50;
const STATUSAR = ['vantar', 'skickar', 'skickad', 'studsad', 'anmald', 'avregistrerad', 'fel', 'borttagen'];
const fel = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const sida = Math.max(0, Math.floor(Number(p.get('sida')) || 0));
  const visa = p.get('visa') ?? '';
  // Tecken som betyder något i PostgREST-filtret tas bort ur sökorden
  const ord = (p.get('sok') ?? '').replace(/[,()*%\\]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 5);

  const supabase = createServerClient();
  let q = supabase.from('kampanj_mottagare')
    .select('id, email, namn, telefon, ort, status, fel, skickad_at, levererad_at, oppnad_at, klickad_at, svarat_at, avregistrerad_at, borttagen_at, till_ringlistan_at', { count: 'exact' });
  if (STATUSAR.includes(visa)) q = q.eq('status', visa);
  else if (visa === 'oppnad') q = q.not('oppnad_at', 'is', null);
  else if (visa === 'svarat') q = q.not('svarat_at', 'is', null);
  for (const o of ord) q = q.or(`email.ilike.*${o}*,namn.ilike.*${o}*,ort.ilike.*${o}*`);

  // Senast skickade först, sedan de som väntar i den ordning de skickas
  const { data, count, error } = await q
    .order('skickad_at', { ascending: false, nullsFirst: false })
    .order('created_at').order('id')
    .range(sida * PER_SIDA, sida * PER_SIDA + PER_SIDA - 1);
  if (error) return fel(error.message, 500);

  return NextResponse.json({
    rader: (data ?? []).map((r) => ({ ...r, namn: namnForst(r.namn) })),
    antal: count ?? 0,
    perSida: PER_SIDA,
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return fel('id krävs');
  const supabase = createServerClient();

  switch (body.action) {
    case 'ta-bort': {
      // Bara de som inte fått mejlet; är det på väg ut just nu hinner det inte stoppas
      const { data, error } = await supabase.from('kampanj_mottagare')
        .update({ status: 'borttagen', borttagen_at: new Date().toISOString() })
        .eq('id', id).in('status', ['vantar', 'fel']).select('id');
      if (error) return fel(error.message, 500);
      return data?.length ? NextResponse.json({ ok: true }) : fel('Mejlet har redan skickats till den här mottagaren');
    }
    case 'lagg-tillbaka': {
      const { error } = await supabase.from('kampanj_mottagare')
        .update({ status: 'vantar', borttagen_at: null, fel: null })
        .eq('id', id).eq('status', 'borttagen');
      return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
    }
    default:
      return fel('Okänd action');
  }
}
