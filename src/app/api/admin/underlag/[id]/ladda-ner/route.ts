import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { nedladdningsnamn } from '@/lib/underlag/namn';

/**
 * Laddar ned ett underlag med sitt beskrivande namn från Flöde, eller kundens
 * filnamn tills filen lästs (@/lib/underlag/namn). Med ?visa öppnas det i
 * webbläsaren i stället — en PDF eller bild visas direkt i fliken.
 *
 * En människa får originalet, precis som kunden skickade det, när filen gjorts
 * kompakt när den kom in (@/lib/underlag/komprimera) — den kompakta har sidor
 * på en fjärdedels A4 och är till för AI:n. Med ?kompakt fås den kompakta.
 *
 * Länken signeras först när någon klickar, i stället för att personvyn skapar
 * en signerad länk per fil varje gång den öppnas. Routen svarar med en
 * omdirigering till lagringen, så filen går inte genom Vercel.
 */

const BUCKET = 'bokforing-underlag';
const SIGNED_URL_TTL = 60;

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sok = new URL(request.url).searchParams;
  const visa = sok.has('visa');
  const supabase = getSupabase();

  const { data: row, error } = await supabase
    .from('bokforing_underlag')
    .select('file_name, file_path, namn, original_path')
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!row?.file_path) return NextResponse.json({ error: 'Hittade inget sådant underlag' }, { status: 404 });

  const { data, error: signError } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(row.original_path && !sok.has('kompakt') ? row.original_path : row.file_path, SIGNED_URL_TTL, visa ? undefined : { download: nedladdningsnamn(row) || true });

  if (signError || !data?.signedUrl) {
    return NextResponse.json({ error: signError?.message || 'Filen saknas i lagringen' }, { status: 404 });
  }

  return NextResponse.redirect(data.signedUrl);
}
