import { NextRequest, NextResponse, after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { userFromRequest } from '@/lib/auth-user';
import { createServerClient } from '@/lib/supabase-server';
import { gorOmFil } from '@/lib/agent/filer';
import { UNDERLAG_BUCKET } from '@/lib/inmail/save-attachments';
import { sorteringVidUppladdning } from '@/lib/underlag/sortering';
import type { Alternativ } from '@/lib/kundfragor/typer';
import { komprimeraUnderlagen } from '@/lib/underlag/komprimera';

/**
 * Filerna på kundens frågesida.
 *
 *   GET ?id=   PDF:ens första sidor som bilder — en PDF i en ruta går inte att
 *              läsa på mobilen
 *   POST       kundens nya fil som svar på en fråga: prepare ger en länk dit
 *              webbläsaren laddar upp, confirm sparar raden. Filen blir en sida
 *              av underlaget frågan gäller, så att Flöde läser dem ihop.
 */
export const maxDuration = 60;

const MAX_SIZE = 50 * 1024 * 1024;
const MAX_SIDOR = 5;
/** Vercel släpper igenom 4,5 MB per svar. */
const MAX_SVAR = 4_000_000;
const TILLATNA = /\.(pdf|jpe?g|png|webp|heic|heif)$/i;

export async function GET(request: NextRequest) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const id = request.nextUrl.searchParams.get('id') ?? '';
  const supabase = createServerClient();
  const { data: f } = await supabase.from('bokforing_underlag').select('file_name, file_path, original_path, mime_type').eq('id', id).eq('user_id', user.id).maybeSingle();
  if (!f) return NextResponse.json({ error: 'Filen finns inte' }, { status: 404 });
  try {
    const { data: blob, error } = await supabase.storage.from(UNDERLAG_BUCKET).download(f.original_path || f.file_path);
    if (error || !blob) throw new Error(error?.message ?? 'filen gick inte att hämta');
    const { bilder } = await gorOmFil(Buffer.from(await blob.arrayBuffer()), f.file_name, f.mime_type ?? '');
    const ut: string[] = [];
    let storlek = 0;
    for (const b of bilder.slice(0, MAX_SIDOR)) {
      storlek += b.length;
      if (storlek > MAX_SVAR) break;
      ut.push(b);
    }
    return NextResponse.json({ bilder: ut, fler: bilder.length > ut.length }, { headers: { 'Cache-Control': 'private, max-age=3600' } });
  } catch (err) {
    console.error('[fragor/fil]', id, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Filen gick inte att visa här' }, { status: 422 });
  }
}

/** Frågan filen hör till. Bara en fråga om en fil som kunden fått och som inte är behandlad. */
async function lasFraga(supabase: SupabaseClient, userId: string, id: string | undefined) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabase.from('kundfragor').select('id, typ, alternativ, underlag_ids').eq('id', id).eq('user_id', userId)
    .in('status', ['skickad', 'besvarad']).is('behandlad_at', null).is('kontext_sparad_at', null).maybeSingle();
  const f = data as { id: string; typ: string; alternativ: Alternativ[]; underlag_ids: string[] } | null;
  return f && (f.typ === 'fil' || f.alternativ.some((a) => a.foljFil)) ? f : null;
}

export async function POST(request: NextRequest) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { action?: string; fraga?: string; fileName?: string; size?: number; mimeType?: string; path?: string };
  const supabase = createServerClient();
  const fraga = await lasFraga(supabase, user.id, body.fraga);
  if (!fraga) return NextResponse.json({ error: 'Frågan behövs inte längre. Du kan gå vidare.' }, { status: 400 });
  const namn = body.fileName?.trim().slice(0, 200) ?? '';
  const size = Number(body.size);
  if (!TILLATNA.test(namn)) return NextResponse.json({ error: 'Ta ett foto eller välj en PDF.' }, { status: 400 });
  if (!(size > 0) || size > MAX_SIZE) return NextResponse.json({ error: `${namn} är större än 50 MB.` }, { status: 400 });

  if (body.action === 'prepare') {
    const safe = namn.replace(/[^a-zA-Z0-9.-]/g, '_').slice(-60) || 'fil';
    const { data, error } = await supabase.storage.from(UNDERLAG_BUCKET)
      .createSignedUploadUrl(`${user.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safe}`);
    if (error || !data) return NextResponse.json({ error: 'Filen gick inte att ladda upp. Försök igen om en stund.' }, { status: 500 });
    return NextResponse.json({ path: data.path, signedUrl: data.signedUrl });
  }

  if (body.action === 'confirm') {
    if (!body.path?.startsWith(`${user.id}/`) || body.path.includes('..')) return NextResponse.json({ error: 'Okänd fil' }, { status: 400 });
    const { error: saknas } = await supabase.storage.from(UNDERLAG_BUCKET).createSignedUrl(body.path, 60);
    if (saknas) return NextResponse.json({ error: 'Filen kom inte fram. Försök igen.' }, { status: 400 });
    // Dokumentets första sida, om frågan gäller precis ett dokument
    let delAv: string | null = null;
    if (fraga.underlag_ids.length === 1) {
      const { data: u } = await supabase.from('bokforing_underlag').select('id, del_av').eq('id', fraga.underlag_ids[0]).eq('user_id', user.id).maybeSingle();
      delAv = (u?.del_av ?? u?.id ?? null) as string | null;
    }
    const mime = body.mimeType?.trim() || 'application/octet-stream';
    const { data, error } = await supabase.from('bokforing_underlag').insert({
      user_id: user.id, file_name: namn, file_path: body.path, file_size: size, mime_type: mime, del_av: delAv,
      ...sorteringVidUppladdning(namn, mime, null),
    }).select('id').single();
    if (error) {
      console.error('[fragor/fil]', error.message);
      return NextResponse.json({ error: 'Filen gick inte att spara. Försök igen om en stund.' }, { status: 500 });
    }
    after(() => komprimeraUnderlagen(supabase, [data.id]));
    return NextResponse.json({ id: data.id });
  }
  return NextResponse.json({ error: 'Okänd åtgärd' }, { status: 400 });
}
