import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Anteckningarna om en kund i Flöde: hur hyran fördelas, vilket abonnemang som
 * är privat. De sparas som byråns kontext för kunden (`flodes_instruktioner`
 * med omfånget kund), som Flöde och Kundsvar får i varje körning och som väger
 * tyngst av det som sägs om kunden. Här syns också det kunden själv svarat i
 * appen när svaret gäller framöver.
 *
 * Inte samma sak som anteckningarna i personkortet (`kund_anteckningar`), som
 * AI:n inte läser.
 *
 *   GET ?userId=   { anteckningar: [{ id, text, at }] }, nyast först
 *   POST           { userId, text }
 *   PATCH          { userId, id, text, fore } — `fore` är texten som var öppen
 *   DELETE         { userId, id }
 */

const MAX_TECKEN = 4000;
const fel = (error: string, status = 400) => NextResponse.json({ error }, { status });
const rensa = (v: unknown) => String(v ?? '').replaceAll('\r', '').trim();
const kundens = () => createServerClient().from('flodes_instruktioner');

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId');
  if (!userId) return fel('userId saknas');
  const { data, error } = await kundens().select('id, text, created_at')
    .eq('typ', 'kontext').eq('omfang', 'kund').eq('user_id', userId).order('created_at', { ascending: false });
  if (error) return fel(error.message, 500);
  return NextResponse.json({ anteckningar: data.map((a) => ({ id: a.id, text: a.text, at: a.created_at })) });
}

export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  const text = rensa(b.text);
  if (typeof b.userId !== 'string') return fel('userId saknas');
  if (!text) return fel('Anteckningen är tom');
  if (text.length > MAX_TECKEN) return fel(`Anteckningen är för lång (högst ${MAX_TECKEN} tecken)`);
  const { error } = await kundens().insert({ typ: 'kontext', omfang: 'kund', steg: 'konteras', user_id: b.userId, text });
  return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
}

export async function PATCH(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  const text = rensa(b.text);
  if (typeof b.userId !== 'string' || typeof b.id !== 'string' || typeof b.fore !== 'string') return fel('userId, id och fore krävs');
  if (!text) return fel('Anteckningen är tom');
  if (text.length > MAX_TECKEN) return fel(`Anteckningen är för lång (högst ${MAX_TECKEN} tecken)`);
  // Jämförs här och inte i frågan: texten kan vara för lång för en adress
  const { data: nu, error: lasFel } = await kundens().select('text').eq('id', b.id).eq('user_id', b.userId).eq('omfang', 'kund').maybeSingle();
  if (lasFel) return fel(lasFel.message, 500);
  if (nu?.text !== b.fore) return fel('Någon annan har ändrat eller tagit bort anteckningen. Kopiera din text och öppna rutan igen.', 409);
  const { error } = await kundens().update({ text }).eq('id', b.id).eq('user_id', b.userId).eq('omfang', 'kund');
  return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  if (typeof b.userId !== 'string' || typeof b.id !== 'string') return fel('userId och id krävs');
  const { error } = await kundens().delete().eq('id', b.id).eq('user_id', b.userId).eq('omfang', 'kund');
  return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
}
