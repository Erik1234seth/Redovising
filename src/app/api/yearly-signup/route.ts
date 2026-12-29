import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { userFromRequest } from '@/lib/auth-user';
import { sendWelcomeEmails } from '@/lib/welcome-email';
import { packages } from '@/data/packages';
import { formateraPris } from '@/lib/kundpris';
import { TIDIGARE_PRIS } from '@/lib/tidigare-pris';
import { arObetald } from '@/lib/obetald';
import { harHaftAbonnemang, meddelaByte } from '@/lib/abonnemang';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Årsvis-modellen: kunden får tillgång direkt utan att betala i förskott.
// Vi fakturerar dem manuellt i Stripe först när vi lämnat in årsbokslutet.
// Status 'invoice' räknas som aktiv access (se AppShell / betalning / valkommen).
export async function POST(req: NextRequest) {
  // Vem det gäller kommer från inloggningen, aldrig från anropet: annars kan
  // vem som helst ändra betalstatus på någon annans konto.
  const user = await userFromRequest(req);
  if (!user?.email) return NextResponse.json({ error: 'Du behöver logga in igen.' }, { status: 401 });
  const userId = user.id;
  const email = user.email;
  const { name, contactMethod } = await req.json().catch(() => ({}));

  // Verifiera att användaren finns och inte redan har en aktiv prenumeration
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, subscription_status, tidigare_pris')
    .eq('id', userId)
    .single();

  if (!profile) {
    return NextResponse.json({ error: 'Användaren hittades inte' }, { status: 404 });
  }

  // Ett obetalt månadsabonnemang ska betalas, inte få ett årsabonnemang bredvid sig
  if (arObetald(profile.subscription_status)) {
    return NextResponse.json({ error: 'Du har redan ett abonnemang där betalningen saknas.' }, { status: 409 });
  }

  const alreadyActive = ['active', 'trialing', 'invoice'].includes(profile.subscription_status ?? '');

  // Måste läsas innan det nya abonnemanget sparas
  const arByte = await harHaftAbonnemang(supabase, email);

  // Ge åtkomst
  await supabase
    .from('profiles')
    .update({ subscription_status: 'invoice' })
    .eq('id', userId);

  // Kundens årspris låses första gången. Går en befintlig årskund igenom
  // flödet igen ska hen inte hamna på ett höjt pris.
  const { data: befintlig } = await supabase
    .from('subscriptions')
    .select('pris_kr')
    .eq('stripe_subscription_id', `yearly_${userId}`)
    .maybeSingle();
  const prisKr: number = befintlig?.pris_kr
    ?? (profile.tidigare_pris ? TIDIGARE_PRIS.yearlyPrice : packages[0].yearlyPrice);

  // Registrera årsabonnemanget så det syns på konto-sidan (idempotent via syntetiskt id)
  await supabase.from('subscriptions').upsert(
    {
      stripe_subscription_id: `yearly_${userId}`,
      email,
      status: 'invoice',
      billing_period: 'yearly',
      pris_kr: prisKr,
      current_period_end: null,
      metadata: { userId, name: name ?? '', plan: 'yearly_invoice' },
    },
    { onConflict: 'stripe_subscription_id' }
  );

  // Välkomstmejl bara till den som är ny. Den som byter abonnemang får inget.
  const planLabel = `${formateraPris(prisKr, 'yearly')} (exkl. moms) – faktureras efter att bokslut och firmans deklaration är inlämnade`;
  if (arByte) {
    if (!alreadyActive) await meddelaByte({ email, name, planLabel });
  } else if (!alreadyActive) {
    try {
      await sendWelcomeEmails({ email, name, contactMethod, planLabel });
    } catch (err) {
      console.error('[yearly-signup] välkomstmejl misslyckades:', err);
    }
  }

  return NextResponse.json({ ok: true });
}
