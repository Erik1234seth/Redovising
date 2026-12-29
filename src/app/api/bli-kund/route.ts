import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { questions } from '@/data/kvalificera-questions';
import { packages } from '@/data/packages';
import { formateraPris } from '@/lib/kundpris';
import { sendWelcomeEmails } from '@/lib/welcome-email';

/**
 * Bli kund-popupen (2026-12-19). Tre anrop, ett per steg som ändrar något:
 *
 *   epost  Mejladressen sparas som lead (contact_requests, contact_method
 *          'bli-kund'). Inget mejl går ut. Den som stannar här får de vanliga
 *          påminnelserna, se leads/reminders.ts.
 *   nej    Svaret på frågorna diskvalificerade. Leadet tas bort igen.
 *   skapa  Namn, telefon, lösenord och upplägg. Kontot skapas direkt. Årsvis:
 *          kunden loggas in i portalen och faktureras efter bokslutet.
 *          Månadsvis (plan: 'monthly'): kunden loggas in på betalsidan och
 *          abonnemanget börjar när kortet är draget, se Stripe-webhooken.
 *
 * GET ger frågorna och priset till mobilappen, som skapar konton med samma tre
 * anrop. Den visar alltså alltid samma pris och frågor som sajten.
 *
 * Årskunden har ingen betalsida, och ingen har onboarding före portalen: företagsnamn
 * och organisationsnummer fylls i därinne.
 */

const METOD = 'bli-kund';

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function normEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200 ? e : null;
}

function ilike(email: string) {
  // Understreck och procent är jokertecken i ilike.
  return email.replace(/[\\%_]/g, '\\$&');
}

async function arKund(supabase: SupabaseClient, email: string) {
  const { count } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .ilike('email', ilike(email));
  return (count ?? 0) > 0;
}

/** Var inloggningen i portalen tar vid. Lokalt app.localhost på samma port. */
function appBase(req: NextRequest) {
  const host = req.headers.get('host') ?? '';
  if (host.includes('localhost')) {
    const port = host.split(':')[1];
    return `http://app.localhost${port ? `:${port}` : ''}`;
  }
  return 'https://app.enklabokslut.se';
}

export function GET() {
  const { price, yearlyPrice } = packages[0];
  return NextResponse.json({
    fragor: questions.map((q) => ({ id: q.id, text: q.kort, passar: !q.disqualifyOn, nej: q.reason })),
    pris: {
      manad: price,
      ar: yearlyPrice,
      text: 'Du betalar hela årsbeloppet efter att bokslut och firmans deklaration är inlämnade.',
    },
  });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Ogiltig förfrågan' }, { status: 400 });
  }

  const email = normEmail(body.email);
  if (!email) return NextResponse.json({ error: 'Skriv in en giltig mejladress.' }, { status: 400 });

  const supabase = db();
  const ref = typeof body.ref === 'string' ? body.ref.slice(0, 40) : null;

  // ── Steg 1: mejladressen ───────────────────────────────────────────────
  if (body.steg === 'epost') {
    if (await arKund(supabase, email)) return NextResponse.json({ ok: true, kund: true });

    const { data: finns } = await supabase
      .from('contact_requests')
      .select('id')
      .eq('contact_method', METOD)
      .ilike('email', ilike(email))
      .limit(1);
    if (!finns?.length) {
      await supabase.from('contact_requests').insert({
        email,
        contact_method: METOD,
        package_type: 'komplett',
        ref,
      });
    }
    return NextResponse.json({ ok: true });
  }

  // ── Svarade fel på frågorna: leadet kastas ─────────────────────────────
  if (body.steg === 'nej') {
    await supabase.from('contact_requests').delete().eq('contact_method', METOD).ilike('email', ilike(email));
    return NextResponse.json({ ok: true });
  }

  // ── Steg 3: skapa kontot ───────────────────────────────────────────────
  if (body.steg === 'skapa') {
    const namn = typeof body.namn === 'string' ? body.namn.trim().slice(0, 120) : '';
    const telefon = typeof body.telefon === 'string' ? body.telefon.trim().slice(0, 40) : '';
    const losenord = typeof body.losenord === 'string' ? body.losenord : '';
    const svar = (body.svar && typeof body.svar === 'object' ? body.svar : {}) as Record<string, unknown>;

    if (!namn) return NextResponse.json({ error: 'Skriv ditt namn.' }, { status: 400 });
    if (!telefon) return NextResponse.json({ error: 'Skriv ditt telefonnummer.' }, { status: 400 });
    if (losenord.length < 8) return NextResponse.json({ error: 'Lösenordet behöver vara minst 8 tecken.' }, { status: 400 });
    if (body.villkor !== true) return NextResponse.json({ error: 'Du behöver godkänna villkoren.' }, { status: 400 });

    // Frågorna kontrolleras här också — popupen ska inte vara enda spärren.
    for (const q of questions) {
      if (svar[q.id] !== !q.disqualifyOn) {
        return NextResponse.json({ error: 'Svaren på frågorna saknas. Börja om från början.' }, { status: 400 });
      }
    }

    if (await arKund(supabase, email)) {
      return NextResponse.json({ error: 'Det finns redan ett konto med den här mejladressen. Logga in i stället.', kund: true }, { status: 409 });
    }

    const { data: skapad, error: skapaFel } = await supabase.auth.admin.createUser({
      email,
      password: losenord,
      // Inget bekräftelsemejl: kunden ska vara inne direkt (Eriks val 2026-12-19).
      email_confirm: true,
      user_metadata: { full_name: namn },
    });
    if (skapaFel || !skapad.user) {
      const finns = /already|registered|exists/i.test(skapaFel?.message ?? '');
      console.error('[bli-kund] createUser:', skapaFel?.message);
      return NextResponse.json(
        finns
          ? { error: 'Det finns redan ett konto med den här mejladressen. Logga in i stället.', kund: true }
          : { error: 'Kontot kunde inte skapas. Försök igen.' },
        { status: finns ? 409 : 500 },
      );
    }
    const userId = skapad.user.id;
    // Mobilappen skickar inget upplägg: där går det inte att betala, så det blir årsvis
    const manadsvis = body.plan === 'monthly';
    const prisKr = packages[0].yearlyPrice;

    const { error: profilFel } = await supabase.from('profiles').upsert(
      {
        id: userId,
        email,
        full_name: namn,
        phone: telefon,
        order_count: 0,
        // Företagsuppgifterna fylls i inne i portalen i stället för i ett steg före.
        onboarding_done: true,
        // Årsupplägget: åtkomst direkt, faktura när bokslutet är inlämnat.
        // Månadsupplägget öppnas av Stripe-webhooken när kortet är draget.
        subscription_status: manadsvis ? null : 'invoice',
        villkor_godkanda_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
    if (profilFel) console.error('[bli-kund] profil:', profilFel.message);

    if (!manadsvis) await supabase.from('subscriptions').upsert(
      {
        stripe_subscription_id: `yearly_${userId}`,
        email,
        status: 'invoice',
        billing_period: 'yearly',
        pris_kr: prisKr,
        current_period_end: null,
        metadata: { userId, name: namn, plan: 'yearly_invoice', kalla: 'bli-kund' },
      },
      { onConflict: 'stripe_subscription_id' },
    );

    // Leadraden får resten av uppgifterna, så att adminpanelen visar hela vägen.
    await supabase
      .from('contact_requests')
      .update({ name: namn, phone: telefon, qualification_answers: svar })
      .eq('contact_method', METOD)
      .ilike('email', ilike(email));

    // Månadskunden får sitt välkomstmejl när betalningen är klar
    if (!manadsvis) try {
      await sendWelcomeEmails({
        email,
        name: namn,
        planLabel: `${formateraPris(prisKr, 'yearly')} (exkl. moms) – faktureras efter att bokslut och firmans deklaration är inlämnade`,
        telefon,
        kalla: `Bli kund-popupen${ref ? ` (${ref})` : ''}`,
        prisText: `Du betalar ${prisKr.toLocaleString('sv-SE')} kr (exkl. moms) för hela året, och fakturan kommer först efter att bokslut och firmans deklaration är inlämnade.`,
      });
    } catch (err) {
      console.error('[bli-kund] välkomstmejl:', err instanceof Error ? err.message : err);
    }

    // Inloggningen sker på app-subdomänen, som har egna kakor. En engångslänk
    // tas fram här (den mejlas inte) och löses in på /auth/fortsatt därborta.
    const { data: lank, error: lankFel } = await supabase.auth.admin.generateLink({ type: 'magiclink', email });
    const tokenHash = lank?.properties?.hashed_token;
    if (lankFel || !tokenHash) {
      console.error('[bli-kund] generateLink:', lankFel?.message);
      return NextResponse.json({ ok: true, url: `${appBase(req)}/auth/login` });
    }
    return NextResponse.json({ ok: true, url: `${appBase(req)}/auth/fortsatt?token_hash=${encodeURIComponent(tokenHash)}${manadsvis ? '&plan=monthly' : ''}` });
  }

  return NextResponse.json({ error: 'Okänt steg' }, { status: 400 });
}
