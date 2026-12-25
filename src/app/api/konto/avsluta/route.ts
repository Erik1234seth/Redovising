import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { userFromRequest } from '@/lib/auth-user';
import { INTERNAL_NOTICE_TO } from '@/lib/email-log';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Kunden ber om att få sitt konto avslutat, från mobilappen. App Store och
 * Google Play kräver att det går att begära i appen när man kan skapa konto där.
 *
 * GET            { begard }  när kunden bad om det, null när ingen begäran väntar
 * POST { orsak? }            ärende i admin och notis till oss
 *
 * Ingenting raderas här: räkenskapsinformation ska sparas i sju år, och
 * uppdraget ska avslutas enligt villkoren. Byrån gör det från personkortet
 * inom 30 dagar och mejlar kunden, som appen lovar.
 */
const TITEL = 'Avsluta kundens konto';
const refFor = (userId: string) => `avsluta-konto:${userId}`;
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function arende(userId: string) {
  const { data, error } = await createServerClient().from('arenden').select('id, status, updated_at')
    .eq('kalla', 'manuell').eq('kalla_ref', refFor(userId)).eq('titel', TITEL).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { id: string; status: string; updated_at: string } | null;
}

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  try {
    const a = await arende(user.id);
    return NextResponse.json({ begard: a?.status === 'oppen' ? a.updated_at : null });
  } catch (err) {
    console.error('[avsluta konto]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Något gick fel. Försök igen.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const body = await request.json().catch(() => null) as { orsak?: unknown } | null;
  const orsak = typeof body?.orsak === 'string' ? body.orsak.trim().slice(0, 1000) : '';

  const supabase = createServerClient();
  const nu = new Date().toISOString();
  try {
    const finns = await arende(user.id);
    // Trycker kunden två gånger blir det ett ärende och en notis
    if (finns?.status === 'oppen') return NextResponse.json({ ok: true, begard: finns.updated_at });

    const { data: profil } = await supabase.from('profiles').select('full_name, email, phone').eq('id', user.id).maybeSingle();
    const mejl = profil?.email ?? user.email ?? '';
    const falt = {
      beskrivning: [
        'Kunden har avslutat sitt konto i mobilappen. Ta bort kontot inom 30 dagar och mejla kunden när det är klart: det har vi lovat i appen, och Apple kräver det. Stäm av fakturan, och skicka bokföringen om kunden bett om den. Räkenskapsinformationen ska sparas i sju år.',
        orsak && `Kundens kommentar: ${orsak}`,
      ].filter(Boolean).join('\n\n'),
      datum: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }),
      person_key: mejl.toLowerCase() || null,
      person_namn: profil?.full_name ?? null,
      status: 'oppen',
      klar_at: null,
      updated_at: nu,
    };
    const { error } = finns
      ? await supabase.from('arenden').update(falt).eq('id', finns.id)
      : await supabase.from('arenden').insert({ ...falt, titel: TITEL, kalla: 'manuell', kalla_ref: refFor(user.id) });
    if (error) throw new Error(error.message);

    // Ärendet är sparat, så en notis som inte går fram stoppar inte kunden
    try {
      const { error: mejlFel } = await new Resend(process.env.RESEND_API_KEY).emails.send({
        from: 'Enkla Bokslut <noreply@enklabokslut.se>',
        to: INTERNAL_NOTICE_TO,
        ...(mejl ? { replyTo: mejl } : {}),
        subject: `Vill avsluta sitt konto – ${profil?.full_name || mejl}`,
        html: `
          <h2 style="color:#0a233d;">En kund vill avsluta sitt konto</h2>
          <p><strong>Namn:</strong> ${html(profil?.full_name ?? '—')}<br><strong>Mejl:</strong> ${html(mejl)}<br><strong>Telefon:</strong> ${html(profil?.phone ?? '—')}</p>
          ${orsak ? `<p><strong>Kommentar:</strong> ${html(orsak).replace(/\n/g, '<br>')}</p>` : ''}
          <p style="font-size:13px;color:#64748b;">Begärt i mobilappen. Inget är raderat än: ta bort kontot inom 30 dagar och mejla kunden när det är klart. Ligger som ärende i admin.</p>`,
      });
      if (mejlFel) throw new Error(mejlFel.message);
    } catch (err) {
      console.error('[avsluta konto] notis:', err instanceof Error ? err.message : err);
    }
    return NextResponse.json({ ok: true, begard: nu });
  } catch (err) {
    console.error('[avsluta konto]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Det gick inte att skicka. Försök igen, eller mejla oss.' }, { status: 500 });
  }
}
