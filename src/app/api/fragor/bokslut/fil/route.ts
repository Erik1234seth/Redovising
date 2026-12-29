import { NextRequest, NextResponse, after } from 'next/server';
import { fragornasKund } from '@/lib/kundfragor/lank';
import { createServerClient } from '@/lib/supabase-server';
import { UNDERLAG_BUCKET } from '@/lib/inmail/save-attachments';
import { sorteringVidUppladdning } from '@/lib/underlag/sortering';
import { komprimeraUnderlagen } from '@/lib/underlag/komprimera';
import { importSieUnderlag } from '@/lib/sie/import';
import { isSieFile } from '@/lib/sie/parse';
import { filfalt } from '@/lib/bokslut/svar';
import { FILTYPER, Svarsfel } from '@/lib/bokslut/typer';

/**
 * Kundens filer till frågorna inför bokslutet: prepare ger en länk dit
 * webbläsaren laddar upp, confirm sparar raden.
 *
 * Kvitton och fakturor blir vanliga underlag, som Flöde läser när byrån kör
 * det. Resten (körjournalen, inventeringslistan, årsbesked) läggs bland Övriga filer
 * under sitt namn och bokförs aldrig.
 */
export const maxDuration = 300;

const MAX_SIZE = 50 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const userId = await fragornasKund(request);
  if (!userId) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { action?: string; fraga?: string; falt?: string; fileName?: string; size?: number; mimeType?: string; path?: string };
  const namn = body.fileName?.trim().slice(0, 200) ?? '';
  const size = Number(body.size);
  if (!FILTYPER.test(namn)) return NextResponse.json({ error: 'Välj ett foto, en PDF eller en Excelfil.' }, { status: 400 });
  if (!(size > 0) || size > MAX_SIZE) return NextResponse.json({ error: `${namn} är större än 50 MB.` }, { status: 400 });

  const supabase = createServerClient();
  try {
    const falt = await filfalt(supabase, userId, body.fraga ?? '', body.falt ?? '');

    if (body.action === 'prepare') {
      const safe = namn.replace(/[^a-zA-Z0-9.-]/g, '_').slice(-60) || 'fil';
      const { data, error } = await supabase.storage.from(UNDERLAG_BUCKET)
        .createSignedUploadUrl(`${userId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safe}`);
      if (error || !data) throw new Error(error?.message ?? 'ingen länk');
      return NextResponse.json({ path: data.path, signedUrl: data.signedUrl });
    }

    if (body.action === 'confirm') {
      if (!body.path?.startsWith(`${userId}/`) || body.path.includes('..')) return NextResponse.json({ error: 'Okänd fil' }, { status: 400 });
      const { error: saknas } = await supabase.storage.from(UNDERLAG_BUCKET).createSignedUrl(body.path, 60);
      if (saknas) return NextResponse.json({ error: 'Filen kom inte fram. Försök igen.' }, { status: 400 });
      const mime = body.mimeType?.trim() || 'application/octet-stream';
      const { data, error } = await supabase.from('bokforing_underlag').insert({
        user_id: userId, file_name: namn, file_path: body.path, file_size: size, mime_type: mime,
        ...(falt.arkivnamn
          ? { namn: falt.arkivnamn, sortering: 'ovrigt', sortering_orsak: 'Svar på en fråga inför bokslutet', sortering_at: new Date().toISOString() }
          : sorteringVidUppladdning(namn, mime, null)),
      }).select('id').single();
      if (error) throw new Error(error.message);
      after(async () => {
        await komprimeraUnderlagen(supabase, [data.id]);
        // Som när filen kommer med mejl
        if (!falt.arkivnamn && isSieFile(namn)) {
          await importSieUnderlag(supabase, data.id).catch((err) => console.error('[fragor/bokslut/fil] SIE:', err instanceof Error ? err.message : err));
        }
      });
      return NextResponse.json({ id: data.id });
    }
    return NextResponse.json({ error: 'Okänd åtgärd' }, { status: 400 });
  } catch (err) {
    if (err instanceof Svarsfel) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error('[fragor/bokslut/fil]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Filen gick inte att spara. Försök igen om en stund.' }, { status: 500 });
  }
}
