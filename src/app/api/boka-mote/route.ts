import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { sendAndLog, INTERNAL_NOTICE_TO } from '@/lib/email-log';
import { createClient } from '@supabase/supabase-js';
import { meetingConfirmationEmail } from '@/lib/emails/meeting-confirmation';
import { sendViaGmail } from '@/lib/emails/send-via-gmail';
import { createMeetingEvent } from '@/lib/googleCalendar';
import { isSlotTaken, SLOT_TAKEN_MESSAGE } from '@/lib/meetingAvailability';
import { TIME_SLOTS } from '@/lib/meetingSlots';

const resend = new Resend(process.env.RESEND_API_KEY);

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('sv-SE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export async function POST(req: NextRequest) {
  try {
    const { name, email, phone, date, time, message, sessionId } = await req.json();

    if (!name || !email || !date || !time) {
      return NextResponse.json({ error: 'Namn, email, datum och tid krävs' }, { status: 400 });
    }

    if (!TIME_SLOTS.includes(time)) {
      return NextResponse.json({ error: 'Ogiltig tid' }, { status: 400 });
    }

    const supabase = getSupabase();

    // Sista kollen innan vi sparar. Besökarens lista över lediga tider hämtades
    // innan formuläret fylldes i, så tiden kan ha blivit tagen under tiden.
    if (await isSlotTaken(supabase, date, time)) {
      return NextResponse.json({ error: SLOT_TAKEN_MESSAGE }, { status: 409 });
    }

    await supabase.from('meetings').insert({ name, email, phone: phone || null, date, time, message: message || null, session_id: sessionId || null, source: 'boka-mote' });

    await createMeetingEvent({ name, email, phone, date, time, message, source: 'boka-mote' });

    const formattedDate = formatDate(date);

    // Notify oss
    await resend.emails.send({
      from: 'Enkla Bokslut <noreply@enklabokslut.se>',
      to: INTERNAL_NOTICE_TO,
      subject: `Nytt möte bokat – ${formattedDate} ${time}`,
      html: `
        <h2>Nytt möte bokat</h2>
        <p><strong>Namn:</strong> ${name}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Telefon:</strong> ${phone || '—'}</p>
        <p><strong>Datum:</strong> ${formattedDate}</p>
        <p><strong>Tid:</strong> ${time}</p>
        ${message ? `<p><strong>Meddelande:</strong> ${message}</p>` : ''}
      `,
    });

    // Confirm to customer — samma mejl som popupen skickar, byggt på ett
    // ställe så att en bokning ser likadan ut oavsett var den gjordes.
    const booking = meetingConfirmationEmail({ name, phone, date, time });

    // Från Eriks Gmail, inte noreply@ — inga mejl till kunder går från noreply.
    // Svaret landar i tråden som mail-AI:n bevakar.
    await sendViaGmail({ to: email, subject: booking.subject, html: booking.html, kind: 'motebokning' });

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error('Booking error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
