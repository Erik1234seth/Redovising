import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { INTERNAL_NOTICE_TO } from '@/lib/email-log';
import { normalizePhone } from '@/lib/sms/phone';

const resend = new Resend(process.env.RESEND_API_KEY);

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * "Bli uppringd" i Jag vill veta mer-popupen (2026-12-19). Bara ett
 * telefonnummer och en frivillig fråga. Personen läggs överst i ringlistan
 * (status ej_ringd) och vi får en notis. Kunden får inget mejl eller sms, och
 * popupen lovar ingen tid.
 */
export async function POST(req: NextRequest) {
  let telefon = '';
  let fraga = '';
  let ref: string | null = null;
  try {
    const body = await req.json();
    telefon = typeof body.telefon === 'string' ? body.telefon.trim().slice(0, 40) : '';
    fraga = typeof body.fraga === 'string' ? body.fraga.trim().slice(0, 2000) : '';
    ref = typeof body.ref === 'string' ? body.ref.slice(0, 40) : null;
  } catch {
    return NextResponse.json({ error: 'Ogiltig förfrågan' }, { status: 400 });
  }

  const normaliserat = normalizePhone(telefon);
  if (!normaliserat) return NextResponse.json({ error: 'Skriv in ett giltigt telefonnummer.' }, { status: 400 });

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const datum = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
  const { error } = await supabase.from('ringlista').insert({
    namn: 'Vill bli uppringd (hemsidan)',
    telefon,
    anteckning: [`Bad om samtal via hemsidan ${datum}.`, fraga && `Fråga: ${fraga}`].filter(Boolean).join('\n'),
    status: 'ej_ringd',
  });
  if (error) {
    console.error('[ring-mig] ringlista:', error.message);
    return NextResponse.json({ error: 'Något gick fel. Försök igen.' }, { status: 500 });
  }

  try {
    await resend.emails.send({
      from: 'Enkla Bokslut <noreply@enklabokslut.se>',
      to: INTERNAL_NOTICE_TO,
      subject: `Vill bli uppringd – ${telefon}`,
      html: `
        <h2 style="color:#0a233d;">Någon vill bli uppringd</h2>
        <p><strong>Telefon:</strong> <a href="tel:${escapeHtml(normaliserat)}">${escapeHtml(telefon)}</a></p>
        <p><strong>Källa:</strong> ${escapeHtml(ref ?? '—')}</p>
        ${fraga ? `<p><strong>Fråga:</strong> ${escapeHtml(fraga).replace(/\n/g, '<br>')}</p>` : ''}
        <p style="font-size:13px;color:#64748b;">Ligger i ringlistan som "Vill bli uppringd (hemsidan)". Svarade ja på enskild firma under 3 miljoner.</p>
      `,
    });
  } catch (err) {
    console.error('[ring-mig] notis:', err instanceof Error ? err.message : err);
  }

  return NextResponse.json({ ok: true });
}
