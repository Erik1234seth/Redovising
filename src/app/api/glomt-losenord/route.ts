import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendViaGmail } from '@/lib/emails/send-via-gmail';
import { SIGNATURE_HTML } from '@/lib/emails/signature';

/**
 * Glömt lösenord. Länken tas fram här och mejlas från Eriks Gmail, som alla
 * andra kundmejl, i stället för Supabase eget mejl.
 *
 * Svaret är detsamma vare sig adressen har ett konto eller inte, så att ingen
 * kan ta reda på vilka som är kunder här.
 */

const KIND = 'nytt_losenord';

/** Produktionen litar inte på Host: en förfalskad adress hade hamnat i mejlet. */
function appBase(req: NextRequest) {
  if (process.env.NODE_ENV !== 'production') {
    const port = (req.headers.get('host') ?? '').split(':')[1];
    return `http://app.localhost${port ? `:${port}` : ''}`;
  }
  return 'https://app.enklabokslut.se';
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return NextResponse.json({ error: 'Skriv en giltig mejladress.' }, { status: 400 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  // Spärr mot att någon fyller en kunds inkorg: högst ett mejl i minuten och
  // fem per dygn. Ett nytt mejl gör dessutom den förra länken ogiltig.
  const { data: senaste } = await supabase
    .from('email_log')
    .select('created_at')
    .eq('kind', KIND)
    .eq('to_email', email)
    .gt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false })
    .limit(5);
  const nyss = senaste?.[0] && Date.now() - new Date(senaste[0].created_at).getTime() < 60_000;
  if (nyss || (senaste?.length ?? 0) >= 5) return NextResponse.json({ ok: true });

  const { data, error } = await supabase.auth.admin.generateLink({ type: 'recovery', email });
  const token = data?.properties?.hashed_token;
  if (error || !token) {
    if (error && error.code !== 'user_not_found') console.error('[glomt-losenord] generateLink:', error.message);
    return NextResponse.json({ ok: true });
  }

  // Koden ligger efter #, så att den inte hamnar i några serverloggar.
  const lank = `${appBase(req)}/auth/nytt-losenord#kod=${encodeURIComponent(token)}`;
  const skickat = await sendViaGmail({
    to: email,
    subject: 'Välj ett nytt lösenord',
    kind: KIND,
    html: `<p>Hej,</p>
<p>Här väljer du ett nytt lösenord till Enkla Bokslut:</p>
<p style="margin:22px 0;"><a href="${lank}" style="display:inline-block; background-color:#0a233d; color:#ffffff; font-weight:700; font-size:16px; text-decoration:none; padding:14px 28px; border-radius:8px;">Välj nytt lösenord</a></p>
<p>Länken fungerar en gång och bara en kort tid. Var det inte du som bad om den kan du strunta i mejlet, då händer ingenting.</p>
${SIGNATURE_HTML}`,
  });
  if (!skickat) {
    return NextResponse.json({ error: 'Mejlet kunde inte skickas. Försök igen om en stund.' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
