import { NextResponse, after } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { agentPa, agentSkickar } from '@/lib/agent/brytare';
import { sessionLank } from '@/lib/agent/klient';
import { korKo, laggJobb } from '@/lib/agent/ko';

/**
 * Medarbetarens körningar: vad den gjort, vad det kostade och vilka verktyg
 * den använde. ?id=<jobb> ger ett jobbs verktygsanrop, ?morgon=1 den senaste
 * morgonsammanfattningen (Översikt). POST kör kön nu eller startar en morgonrunda.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const supabase = createServerClient();
  const url = new URL(request.url);
  const id = url.searchParams.get('id');

  if (url.searchParams.get('morgon')) {
    const { data } = await supabase.from('agent_jobb').select('id, sammanfattning, klar_at')
      .eq('typ', 'morgon').eq('status', 'klar').not('sammanfattning', 'is', null)
      .order('klar_at', { ascending: false }).limit(1).maybeSingle();
    return NextResponse.json({ morgon: data ?? null, pa: agentPa() });
  }

  if (id) {
    const { data: jobb } = await supabase.from('agent_jobb').select('session_id').eq('id', id).maybeSingle();
    const { data, error } = await supabase.from('agent_verktygsanrop')
      .select('event_id, namn, indata, resultat, fel, created_at, klar_at').eq('jobb_id', id).order('created_at');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({
      anrop: (data ?? []).map((a) => ({ ...a, resultat: String(a.resultat ?? '').slice(0, 4000) })),
      lank: jobb?.session_id ? sessionLank(jobb.session_id as string) : null,
    });
  }

  const [{ data, error }, { data: kostnad }] = await Promise.all([
    supabase.from('agent_jobb').select('id, typ, person_key, status, fel, sammanfattning, kostnad_usd, created_at, startad_at, klar_at, refs')
      .order('created_at', { ascending: false }).limit(100),
    supabase.from('agent_jobb').select('kostnad_usd').gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString()),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    jobb: data ?? [],
    kostnad30d: (kostnad ?? []).reduce((s, r) => s + Number(r.kostnad_usd ?? 0), 0),
    pa: agentPa(),
    skickar: agentSkickar(),
  });
}

export async function POST(request: Request) {
  if (!agentPa()) return NextResponse.json({ error: 'Medarbetaren är avstängd' }, { status: 409 });
  const { action } = await request.json().catch(() => ({}));
  if (action === 'morgon') {
    const id = await laggJobb({ typ: 'morgon' });
    return NextResponse.json({ ok: true, jobb: id });
  }
  if (action === 'kor') {
    after(() => korKo(Date.now() + 280_000));
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'action måste vara kor eller morgon' }, { status: 400 });
}
