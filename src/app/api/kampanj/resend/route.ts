import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createServerClient } from '@/lib/supabase-server';
import { pausaVidBehov } from '@/lib/kampanj';

/**
 * Resends webhook för utskicket: levererat, studsat, anmält som skräppost,
 * öppnat och klickat. Läggs upp i Resend under Webhooks med adressen
 * https://www.enklabokslut.se/api/kampanj/resend (med www: utan går det via
 * en omdirigering som webhooken inte följer), och nyckeln därifrån sätts som
 * RESEND_KAMPANJ_WEBHOOK_SECRET.
 *
 * Händelser för andra mejl än utskickets (välkomstmejl m.m. går också via
 * Resend) hittar ingen rad och ignoreras.
 */

export async function POST(request: Request) {
  const secret = process.env.RESEND_KAMPANJ_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'RESEND_KAMPANJ_WEBHOOK_SECRET saknas' }, { status: 500 });

  const payload = await request.text();
  let event;
  try {
    event = new Resend(process.env.RESEND_API_KEY).webhooks.verify({
      payload,
      headers: {
        id: request.headers.get('svix-id') ?? '',
        timestamp: request.headers.get('svix-timestamp') ?? '',
        signature: request.headers.get('svix-signature') ?? '',
      },
      webhookSecret: secret,
    });
  } catch {
    return NextResponse.json({ error: 'Ogiltig signatur' }, { status: 401 });
  }

  if (!event.type.startsWith('email.') || !('email_id' in event.data)) return NextResponse.json({ ok: true });
  const resendId = event.data.email_id;
  const nar = event.created_at || new Date().toISOString();
  const supabase = createServerClient();
  const rad = () => supabase.from('kampanj_mottagare');

  switch (event.type) {
    case 'email.delivered':
      await rad().update({ levererad_at: nar }).eq('resend_id', resendId).is('levererad_at', null);
      break;
    case 'email.opened':
      await rad().update({ oppnad_at: nar }).eq('resend_id', resendId).is('oppnad_at', null);
      break;
    case 'email.clicked':
      // Den som klickat har också öppnat, även om bilderna var avstängda
      await rad().update({ klickad_at: nar }).eq('resend_id', resendId).is('klickad_at', null);
      await rad().update({ oppnad_at: nar }).eq('resend_id', resendId).is('oppnad_at', null);
      break;
    case 'email.bounced': {
      // Tillfälliga studsar (full brevlåda o.d.) räknas inte
      if (event.data.bounce?.type && event.data.bounce.type !== 'Permanent') break;
      await rad().update({ status: 'studsad', fel: event.data.bounce?.message ?? null })
        .eq('resend_id', resendId).in('status', ['skickad', 'skickar']);
      await pausaVidBehov(supabase);
      break;
    }
    case 'email.complained':
      await rad().update({ status: 'anmald' }).eq('resend_id', resendId);
      await pausaVidBehov(supabase);
      break;
  }
  return NextResponse.json({ ok: true });
}
