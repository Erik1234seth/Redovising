import { NextRequest, NextResponse } from 'next/server';
import { stripe } from '@/lib/stripe';
import { createClient } from '@supabase/supabase-js';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { userFromRequest } from '@/lib/auth-user';
import { arObetald } from '@/lib/obetald';
import { TIDIGARE_PRIS } from '@/lib/tidigare-pris';

const PRICE_IDS = {
  // 399 kr. Står här och inte i en miljövariabel: den pekade på det gamla
  // priset, och då betalade nya kunder 299 kr utan att det syntes.
  monthly: 'price_1UU0Dr6Lha0z8jA9MJo9ujOB',
  yearly: process.env.STRIPE_YEARLY_PRICE_ID!,
};

/** Det tidigare månadspriset, 299 kr. Gäller den som kom in via länken (profiles.tidigare_pris). */
const TIDIGARE_MONTHLY_PRICE_ID = process.env.STRIPE_MONTHLY_PRICE_ID_TIDIGARE;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  // Vem det gäller kommer från inloggningen. Webhooken kopplar abonnemanget
  // till profilen med userId, så det får aldrig saknas.
  const user = await userFromRequest(req);
  if (!user?.email) return NextResponse.json({ error: 'Du behöver logga in igen.' }, { status: 401 });
  const { billingPeriod } = await req.json();

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, subscription_status, tidigare_pris')
    .eq('id', user.id)
    .maybeSingle();
  const status = profile?.subscription_status ?? null;
  if (['active', 'trialing'].includes(status ?? '') || arObetald(status)) {
    return NextResponse.json({ error: 'Du har redan ett månadsabonnemang.' }, { status: 409 });
  }
  const byterFranAr = status === 'invoice';

  // Bara när strömbrytaren i arsbetalning.ts är på.
  if (billingPeriod === 'monthly' && baraArsbetalning()) {
    return NextResponse.json(
      { error: 'För 2026 finns bara årsbetalning: 399 kr/mån som betalas årsvis, 4 788 kr för hela året.' },
      { status: 400 }
    );
  }

  let priceId = PRICE_IDS[billingPeriod as 'monthly' | 'yearly'];
  if (billingPeriod === 'monthly' && TIDIGARE_MONTHLY_PRICE_ID) {
    // Den som har det tidigare årspriset behåller det tidigare priset per månad
    const { data: ar } = await supabase
      .from('subscriptions')
      .select('pris_kr')
      .eq('stripe_subscription_id', `yearly_${user.id}`)
      .maybeSingle();
    if (profile?.tidigare_pris || ar?.pris_kr === TIDIGARE_PRIS.yearlyPrice) priceId = TIDIGARE_MONTHLY_PRICE_ID;
  }
  if (!priceId) {
    return NextResponse.json({ error: 'Ogiltig betalningsperiod' }, { status: 400 });
  }

  // Redirekta tillbaka till samma domän som kunden faktiskt är på (app-subdomänen),
  // inte den globala NEXT_PUBLIC_SITE_URL (som pekar på marketing-domänen).
  const origin = req.headers.get('origin') || req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      customer_email: user.email,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      // Räkna och ta ut moms automatiskt (kräver Stripe Tax + svensk registrering)
      automatic_tax: { enabled: true },
      // Låt företagskunder ange sitt moms-/org-nr
      tax_id_collection: { enabled: true },
      success_url: `${origin}${byterFranAr ? '/konto?byte=klart' : '/valkommen'}`,
      cancel_url: `${origin}${byterFranAr ? '/konto' : '/betalning'}`,
      metadata: { userId: user.id, name: profile?.full_name ?? '' },
      locale: 'sv',
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Kunde inte starta betalningen';
    console.error('[stripe/checkout] error:', message);
    return NextResponse.json({ error: 'Kunde inte starta betalningen. Försök igen eller kontakta oss.' }, { status: 500 });
  }
}
