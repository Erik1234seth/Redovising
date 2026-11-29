import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { UNDERLAG_BUCKET } from '@/lib/inmail/save-attachments';
import { tolkaKvittens } from '@/lib/kvittens';
import { pdfRader } from '@/lib/kvittens-pdf';
import type { DeklTyp } from '@/lib/deadlines';

/**
 * Kvittensen från Skatteverket, på sidan Inlämning.
 *
 * POST (formulär) fil + action=las
 *   → { kvittens }: det som gick att läsa ur filen. Sidan jämför med kunden.
 * POST (formulär) fil + action=spara + profileId + typ + period
 *   → { id, at, kvittensNamn }: perioden markeras inlämnad med kvittensen.
 *   En gammal kvittens för samma period ersätts.
 */

export const runtime = 'nodejs';

const TYPER: DeklTyp[] = ['moms', 'ne', 'ps'];
const MAX = 4 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const fil = form?.get('fil');
  if (!(fil instanceof File)) return NextResponse.json({ error: 'Ingen fil' }, { status: 400 });
  if (fil.size > MAX) return NextResponse.json({ error: 'Filen är större än 4 MB' }, { status: 400 });
  const buffer = Buffer.from(await fil.arrayBuffer());
  const arPdf = fil.type === 'application/pdf' || fil.name.toLowerCase().endsWith('.pdf');

  if (form!.get('action') === 'las') {
    if (!arPdf) return NextResponse.json({ kvittens: tolkaKvittens([]) });
    try {
      return NextResponse.json({ kvittens: tolkaKvittens(await pdfRader(buffer)) });
    } catch (e) {
      console.error('[admin/inlamning/kvittens] kunde inte läsa', e);
      return NextResponse.json({ kvittens: tolkaKvittens([]) });
    }
  }

  const profileId = String(form!.get('profileId') || '');
  const typ = String(form!.get('typ') || '') as DeklTyp;
  const period = String(form!.get('period') || '');
  if (!profileId || !TYPER.includes(typ) || !/^\d{4}(-(0[1-9]|1[0-2])|-K[1-4])?$/.test(period)) {
    return NextResponse.json({ error: 'profileId, typ och period krävs' }, { status: 400 });
  }

  const supabase = createServerClient();
  const safe = fil.name.replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, 60) || 'kvittens';
  const path = `kvittenser/${profileId}/${Date.now()}_${safe}`;
  const { error: upFel } = await supabase.storage.from(UNDERLAG_BUCKET).upload(path, buffer, { contentType: fil.type || 'application/octet-stream' });
  if (upFel) return NextResponse.json({ error: `Kunde inte spara kvittensen: ${upFel.message}` }, { status: 500 });

  const { data: gammal } = await supabase.from('inlamningar').select('kvittens_path')
    .eq('profile_id', profileId).eq('typ', typ).eq('period', period).maybeSingle();
  const { data, error } = await supabase.from('inlamningar')
    .upsert({ profile_id: profileId, typ, period, kvittens_path: path, kvittens_namn: fil.name }, { onConflict: 'profile_id,typ,period' })
    .select('id, inlamnad_at').single();
  if (error) {
    await supabase.storage.from(UNDERLAG_BUCKET).remove([path]);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (gammal?.kvittens_path && gammal.kvittens_path !== path) await supabase.storage.from(UNDERLAG_BUCKET).remove([gammal.kvittens_path]);
  return NextResponse.json({ id: data.id, at: data.inlamnad_at, kvittensNamn: fil.name });
}
