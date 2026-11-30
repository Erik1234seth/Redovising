import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Medarbetarens anteckningstavla: ärendena den själv har skapat (öppna och
 * klara senaste veckan) och de bestående anteckningarna som följer med i alla
 * svar (ai_anteckningar, samma som i inkorgen).
 */
export async function GET() {
  const supabase = createServerClient();
  const vecka = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const falt = 'id, titel, beskrivning, datum, person_key, person_namn, kalla, ai_status, ai_motivering, klar_at, created_at';
  const [oppna, klara, anteckningar] = await Promise.all([
    // Bara ärenden medarbetaren själv har skapat — de tidigare (inkorgen, ärende-AI:n, för hand) finns på Ärenden
    supabase.from('arenden').select(falt).eq('kalla', 'agent').eq('status', 'oppen').order('datum', { ascending: true, nullsFirst: false }),
    supabase.from('arenden').select(falt).eq('kalla', 'agent').eq('status', 'klar').gte('klar_at', vecka)
      .order('klar_at', { ascending: false }).limit(20),
    supabase.from('ai_anteckningar').select('id, text, omfang, email, telefon, person_namn, created_at').order('created_at', { ascending: false }),
  ]);
  if (oppna.error) return NextResponse.json({ error: oppna.error.message }, { status: 500 });
  return NextResponse.json({ oppna: oppna.data ?? [], klara: klara.data ?? [], anteckningar: anteckningar.data ?? [] });
}

/** Lägg till en allmän anteckning ({action:'ny', text}) eller ta bort en ({action:'bort', id}). */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const supabase = createServerClient();
  if (body.action === 'ny') {
    const text = String(body.text ?? '').trim();
    if (!text) return NextResponse.json({ error: 'Anteckningen är tom' }, { status: 400 });
    const { error } = await supabase.from('ai_anteckningar').insert({ text: text.slice(0, 2000), omfang: 'generell' });
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
  }
  if (body.action === 'bort' && body.id) {
    const { error } = await supabase.from('ai_anteckningar').delete().eq('id', body.id);
    return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Okänd action' }, { status: 400 });
}
