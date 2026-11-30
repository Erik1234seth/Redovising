import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { utforForslag, type Forslag } from '@/lib/underlag/agent-andringar';

/**
 * Medarbetarens förslag om ändrade underlag. Ingenting ändras förrän någon
 * trycker Godkänn; då körs samma kod som adminpanelens egna knappar.
 */

const BUCKET = 'bokforing-underlag';

export async function GET() {
  const supabase = createServerClient();
  const [{ data: vantar, error }, { data: beslutade }] = await Promise.all([
    supabase.from('agent_forslag').select('*').eq('status', 'vantar').order('created_at'),
    supabase.from('agent_forslag').select('*').neq('status', 'vantar').order('beslutad_at', { ascending: false }).limit(20),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const alla = [...(vantar ?? []), ...(beslutade ?? [])];
  const ids = [...new Set(alla.flatMap((f) => [f.underlag_id, (f.data as { ny_underlag_id?: string } | null)?.ny_underlag_id]).filter(Boolean))] as string[];
  const { data: underlag } = ids.length
    ? await supabase.from('bokforing_underlag')
      .select('id, namn, file_name, file_path, original_path, created_at, sortering, underlag_ar, verifikationer_inlagda_at').in('id', ids)
    : { data: [] };

  const filer: Record<string, { namn: string; inkom: string; sortering: string | null; ar: number | null; bokfort: boolean; lank: string | null }> = {};
  for (const u of underlag ?? []) {
    const { data: l } = await supabase.storage.from(BUCKET).createSignedUrl((u.original_path || u.file_path) as string, 60 * 60);
    filer[u.id as string] = {
      namn: (u.namn || u.file_name) as string,
      inkom: String(u.created_at).slice(0, 10),
      sortering: u.sortering as string | null,
      ar: u.underlag_ar as number | null,
      bokfort: !!u.verifikationer_inlagda_at,
      lank: l?.signedUrl ?? null,
    };
  }
  return NextResponse.json({ vantar: vantar ?? [], beslutade: beslutade ?? [], filer });
}

export async function POST(request: Request) {
  const supabase = createServerClient();
  const { id, beslut } = await request.json().catch(() => ({}));
  if (typeof id !== 'string' || (beslut !== 'godkann' && beslut !== 'avsla')) {
    return NextResponse.json({ error: 'id och beslut (godkann eller avsla) krävs' }, { status: 400 });
  }
  const nu = new Date().toISOString();

  if (beslut === 'avsla') {
    const { data } = await supabase.from('agent_forslag').update({ status: 'avslagen', beslutad_at: nu })
      .eq('id', id).eq('status', 'vantar').select('id').maybeSingle();
    if (!data) return NextResponse.json({ error: 'Förslaget är redan avgjort' }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  // Ta förslaget först, så att två klick inte utför det två gånger
  const { data: f } = await supabase.from('agent_forslag').update({ status: 'godkand', beslutad_at: nu })
    .eq('id', id).eq('status', 'vantar').select('id, underlag_id, atgard, data').maybeSingle();
  if (!f) return NextResponse.json({ error: 'Förslaget är redan avgjort' }, { status: 409 });
  try {
    await utforForslag(supabase, f as Forslag);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err);
    await supabase.from('agent_forslag').update({ status: 'fel', fel }).eq('id', id);
    return NextResponse.json({ error: fel }, { status: 500 });
  }
}
