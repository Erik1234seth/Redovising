import { NextRequest, NextResponse, after } from 'next/server';
import { svaraPaAnteckning } from '@/lib/emails/anteckning-svar';
import { Resend } from 'resend';
import { INTERNAL_NOTICE_TO } from '@/lib/email-log';
import { sendViaGmail } from '@/lib/emails/send-via-gmail';
import { SIGNATURE_HTML } from '@/lib/emails/signature';
import { websiteWelcomeEmail } from '@/lib/emails/lead-welcome';
import { WELCOME_EMAIL_KIND, welcomeSms, sendLeadSms } from '@/lib/sms/lead';
import { normalizePhone } from '@/lib/sms/phone';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { questions } from '@/data/kvalificera-questions';
import { meetingConfirmationEmail, formatMeetingSlot } from '@/lib/emails/meeting-confirmation';
import { createMeetingEvent } from '@/lib/googleCalendar';
import { isSlotTaken, SLOT_TAKEN_MESSAGE } from '@/lib/meetingAvailability';
import { TIME_SLOTS } from '@/lib/meetingSlots';

const resend = new Resend(process.env.RESEND_API_KEY);

const CORAL = '#E95C63';
const NAV_BG = '#173b57';

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Är personen redan kund? Då är "skapa ditt konto" fel mejl att få.
async function isCustomer(supabase: SupabaseClient, email: string) {
  const { count } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    // Understreck och procent är jokertecken i ilike, och understreck är
    // vanligt i mejladresser.
    .ilike('email', email.trim().toLowerCase().replace(/[\\%_]/g, '\\$&'));
  return (count ?? 0) > 0;
}

// Välkomstmejlet, med AI:ns svar på anteckningen om personen skrivit något.
// Körs efter att formuläret fått sitt svar, så att besökaren inte väntar på
// AI:n. Går AI-anropet inte skickas mejlet utan svaret.
//
// Efter mejlet går samma SMS som Facebook-leads får ("vi har precis skickat
// ett mejl till dig"), men bara om mejlet faktiskt gick iväg.
async function sendWelcomeEmail(params: {
  supabase: SupabaseClient;
  email: string;
  phone: unknown;
  name: string;
  answeredQuestions: boolean;
  notes: unknown;
}) {
  try {
    const anteckning = typeof params.notes === 'string' ? params.notes.trim() : '';
    const svar = anteckning
      ? await svaraPaAnteckning({ supabase: params.supabase, email: params.email, anteckning })
      : null;
    const welcome = websiteWelcomeEmail({
      email: params.email,
      namn: params.name,
      answeredQuestions: params.answeredQuestions,
      svar: svar?.svar,
      passar: svar?.passar,
    });
    const emailed = await sendViaGmail({ to: params.email, subject: welcome.subject, html: welcome.html, kind: WELCOME_EMAIL_KIND });
    if (emailed) {
      const phone = normalizePhone(typeof params.phone === 'string' ? params.phone : null);
      await sendLeadSms(params.supabase, phone, welcomeSms());
    }
  } catch (err) {
    console.error('[valkommen-lead] välkomstmejlet kunde inte skickas:', err instanceof Error ? err.message : err);
  }
}

// Leads from the ad/brev funnel (/valkommen, and the popups on the landing
// page). Qualified visitors only — disqualified ones are sent to /kontakt
// instead and never reach this route.
export async function POST(request: NextRequest) {
  try {
    const { name, email, phone, notes, contactMethod, meetingDate, meetingTime, ref, answers } = await request.json();
    const hasMeeting = !!meetingDate && !!meetingTime;
    const formattedMeeting = hasMeeting ? formatMeetingSlot(meetingDate, meetingTime) : '';
    const hasAnswers = !!answers && Object.keys(answers).length > 0;
    const sourceWord =
      typeof ref === 'string' && ref.toLowerCase().startsWith('brev-') ? 'brev' :
      ref === 'hemsida-kontakt' ? 'hemsidan' :
      ref === 'kontaktsida' ? 'kontaktsidan' :
      typeof ref === 'string' && ref.startsWith('veta-mer') ? 'Jag vill veta mer' : 'annons';
    const contactMethodLabel =
      hasMeeting ? `Bokat möte – ${formattedMeeting}` :
      contactMethod === 'phone' ? 'Ring mig' :
      contactMethod === 'email' ? 'Mejla mig' : '—';

    // Utan bokad tid lovar vi alltid ett mejl tillbaka, aldrig ett samtal —
    // oavsett om besökaren lämnat telefonnummer eller kryssat "Ring mig".
    // Numret är bara extra kontaktväg för oss internt. Har de däremot bokat en
    // tid i popupen är samtalet utlovat, och då säger både mail och
    // bekräftelseskärm samma sak.

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return NextResponse.json({ error: 'Ogiltig e-postadress' }, { status: 400 });
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Kollen ligger före allt sparande: säger vi nej till tiden ska varken lead
    // eller mejl bli kvar. Besökaren står kvar i popupen och väljer en ny tid.
    if (hasMeeting) {
      if (!TIME_SLOTS.includes(meetingTime)) {
        return NextResponse.json({ error: 'Ogiltig tid' }, { status: 400 });
      }
      if (await isSlotTaken(supabase, meetingDate, meetingTime)) {
        return NextResponse.json({ error: SLOT_TAKEN_MESSAGE }, { status: 409 });
      }
    }

    await supabase.from('contact_requests').insert({
      name: name || null,
      email,
      phone: phone || null,
      notes: notes || null,
      contact_method: contactMethod || null,
      package_type: 'komplett',
      ref: typeof ref === 'string' ? ref.slice(0, 40) : null,
      qualification_answers: answers || null,
    });

    // Bokad tid lever i samma tabell som /boka-mote och kontaktflödet, så
    // adminpanelens tidslinje och de upptagna tiderna stämmer oavsett var
    // bokningen gjordes.
    if (hasMeeting) {
      await supabase.from('meetings').insert({
        name: name || null,
        email,
        phone: phone || null,
        date: meetingDate,
        time: meetingTime,
        message: notes || null,
        source: 'popup',
      });

      await createMeetingEvent({
        name: name || 'Namn saknas',
        email,
        phone,
        date: meetingDate,
        time: meetingTime,
        message: notes,
        source: 'popup',
      });
    }

    // Bara frågorna personen faktiskt fick: Jag vill veta mer ställer en av tre.
    const answerRows = questions
      .filter((q) => answers?.[q.id] !== undefined)
      .map((q) => {
        const a = answers?.[q.id];
        const value = a === true ? 'Ja' : a === false ? 'Nej' : a === 'unknown' ? 'Vet inte' : '—';
        return `<tr>
          <td style="padding:6px 12px 6px 0;font-size:13px;color:#5a6a7a;">${q.text}</td>
          <td style="padding:6px 0;font-size:13px;font-weight:700;color:#173b57;white-space:nowrap;">${value}</td>
        </tr>`;
      })
      .join('');
    const hasUnknownAnswer = questions.some((q) => answers?.[q.id] === 'unknown');

    // Notify oss
    await resend.emails.send({
      from: 'Enkla Bokslut <noreply@enklabokslut.se>',
      replyTo: email,
      to: INTERNAL_NOTICE_TO,
      subject: hasMeeting
        ? `Möte bokat – ${formattedMeeting} – ${name || email}`
        : `Nytt lead från ${sourceWord}${ref ? ` (${ref})` : ''} – ${name || email}`,
      html: `
        <h2 style="color:${NAV_BG};">Nytt lead från ${sourceWord}</h2>
        <p><strong>Namn:</strong> ${name || '—'}</p>
        <p><strong>E-post:</strong> ${email}</p>
        <p><strong>Telefon:</strong> ${phone || '—'}</p>
        <p><strong>Vill bli kontaktad via:</strong> <span style="color:${NAV_BG};font-weight:700;">${contactMethodLabel}</span></p>
        <p><strong>Källa:</strong> ${ref || '— (ingen ref i länken)'}</p>
        ${notes ? `<p><strong>Anteckningar:</strong> ${escapeHtml(String(notes)).replace(/\n/g, '<br>')}</p>` : ''}
        ${hasAnswers ? `
        <hr>
        <h3 style="color:${NAV_BG};">Kvalificeringssvar</h3>
        <table cellpadding="0" cellspacing="0">${answerRows}</table>
        <p style="font-size:13px;color:${hasUnknownAnswer ? '#E95C63;font-weight:700;' : '#8fa3b1;'}">${
          hasUnknownAnswer
            ? 'Osäker på minst en fråga (se "Vet inte" ovan) — dubbelkolla innan du hör av dig.'
            : 'Personen klarade frågorna ovan.'
        } Svara direkt på det här mailet för att nå kunden.</p>
        ` : `
        <hr>
        <p style="font-size:13px;color:#8fa3b1;">Skickat direkt via kontaktformuläret på hemsidan (ingen kvalificering). Svara direkt på det här mailet för att nå kunden.</p>
        `}
      `,
    });

    // Mejlet till besökaren — alltid från erik@ via Gmail, aldrig från noreply@.
    // Svarar besökaren landar svaret i inkorgen som mail-AI:n bevakar.
    //
    // Inget mejl här lovar att vi hör av oss. Tack-mejlet ("vi hör av oss inom
    // kort") är borttaget 2026-12-19: ingenting följde upp det automatiskt, och
    // 9 av 21 som fick det hörde aldrig av oss. I stället får alla som inte är
    // kunder det första mejlet, med hur det funkar, priset och en knapp för att
    // skapa konto — också den som fått det förut, för det är fortfarande det
    // mejl som svarar på det de bett om.
    const fullName = typeof name === 'string' ? name.trim() : '';

    if (hasMeeting) {
      // Bokade tider får samma mejl som /boka-mote skickar.
      const booking = meetingConfirmationEmail({ name, phone, date: meetingDate, time: meetingTime });
      await sendViaGmail({ to: email, subject: booking.subject, html: booking.html, kind: 'motebokning' });
    } else if (await isCustomer(supabase, email)) {
      // Kunder som skriver en fråga (oftast via /kontakt) får ett kvitto på att
      // den kommit fram. Själva frågan når oss i notisen ovan, med svara-till
      // satt till kunden — samma väg som kontaktsidans gamla formulär.
      const hej = `<p>Hej${fullName ? ' ' + escapeHtml(fullName.split(/\s+/)[0]) : ''},</p>`;
      const fraga = typeof notes === 'string' ? notes.trim() : '';
      await sendViaGmail({
        to: email,
        subject: fraga ? 'Vi har fått din fråga' : 'Du har redan ett konto hos oss',
        kind: 'lead_bekraftelse',
        html: fraga
          ? `${hej}
<p>Tack för ditt meddelande, det har kommit fram till oss:</p>
<blockquote style="margin:0 0 14px 0; padding-left:12px; border-left:3px solid #9cc9ec; color:#475569;">${escapeHtml(fraga).replace(/\n/g, '<br>')}</blockquote>
<p>Vill du lägga till något är det bara att svara på det här mejlet. Du loggar in på <a href="https://app.enklabokslut.se">app.enklabokslut.se</a>.</p>
${SIGNATURE_HTML}`
          : `${hej}
<p>Du har redan ett konto hos EnklaBokslut med den här mejladressen. Du loggar in på <a href="https://app.enklabokslut.se">app.enklabokslut.se</a>.</p>
<p>Har du en fråga är det bara att svara på det här mejlet.</p>
${SIGNATURE_HTML}`,
      });
    } else {
      after(() => sendWelcomeEmail({ supabase, email, phone, name: fullName, answeredQuestions: hasAnswers, notes }));
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error('Valkommen lead error:', error);
    return NextResponse.json({ error: 'Kunde inte skicka. Försök igen.' }, { status: 500 });
  }
}
