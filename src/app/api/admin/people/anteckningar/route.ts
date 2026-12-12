import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { build, locate } from '@/lib/personer';

/**
 * Byråns anteckningar om en kund (`kund_anteckningar`), i kundvyn under
 * Kundkontext. Bara för byrån — AI:n läser dem inte.
 *
 * Läses på alla personens nycklar, så att en anteckning följer med när två
 * personer slås ihop. Ny anteckning sparas på personens huvudnyckel.
 */

async function nycklarFor(key: string) {
  const p = locate(await build(), key);
  if (!p) return null;
  return { huvud: p.key, alla: [...new Set([p.key, ...p.aliases])] };
}

export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get('key') ?? '';
  const n = await nycklarFor(key);
  if (!n) return NextResponse.json({ error: 'Hittade ingen sådan person' }, { status: 404 });
  const { data, error } = await createServerClient().from('kund_anteckningar')
    .select('id, text, created_at').in('person_key', n.alla).order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ anteckningar: (data ?? []).map((a) => ({ id: a.id, text: a.text, at: a.created_at })) });
}

/** {action:'ny', key, text} eller {action:'bort', id}. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const supabase = createServerClient();
  if (body.action === 'ny') {
    const text = String(body.text ?? '').trim();
    if (!text) return NextResponse.json({ error: 'Anteckningen är tom' }, { status: 400 });
    const n = await nycklarFor(String(body.key ?? ''));
    if (!n) return NextResponse.json({ error: 'Hittade ingen sådan person' }, { status: 404 });
    const { error } = await supabase.from('kund_anteckningar').insert({ person_key: n.huvud, text: text.slice(0, 5000) });
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
  }
  if (body.action === 'bort' && body.id) {
    const { error } = await supabase.from('kund_anteckningar').delete().eq('id', body.id);
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Okänd action' }, { status: 400 });
}
