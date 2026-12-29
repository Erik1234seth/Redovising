import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { createClient } from '@supabase/supabase-js';
import { sendWelcomeEmails } from '@/lib/welcome-email';
import { formateraPris } from '@/lib/kundpris';
import { arObetald } from '@/lib/obetald';
import { avslutaArsabonnemang, harHaftAbonnemang, meddelaByte } from '@/lib/abonnemang';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  const body = await req.text();
  const sig = req.headers.get('stripe-signature');

  if (!sig) return NextResponse.json({ error: 'No signature' }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const subscription = await stripe.subscriptions.retrieve(session.subscription as string) as any;
    const price = subscription.items.data[0].price;
    const billingPeriod = price.recurring?.interval === 'year' ? 'yearly' : 'monthly';

    // Måste läsas innan det nya abonnemanget sparas
    const arByte = !!session.customer_email && await harHaftAbonnemang(supabase, session.customer_email);

    await supabase.from('subscriptions').upsert(
      {
        stripe_customer_id: session.customer as string,
        stripe_subscription_id: session.subscription as string,
        email: session.customer_email,
        status: subscription.status,
        price_id: price.id,
        billing_period: billingPeriod,
        // Låser kundens pris. Höjer vi priset senare ligger kunden kvar här.
        pris_kr: price.unit_amount != null ? price.unit_amount / 100 : null,
        current_period_end: subscription.current_period_end
          ? new Date(subscription.current_period_end * 1000).toISOString()
          : null,
        metadata: session.metadata,
      },
      { onConflict: 'stripe_subscription_id' }
    );

    // Koppla prenumerationen till användarens profil så app-låsningen släpper
    const userId = session.metadata?.userId || session.client_reference_id;
    if (userId) {
      await supabase
        .from('profiles')
        .update({
          subscription_status: subscription.status,
          obetald_sedan: null,
          stripe_customer_id: session.customer as string,
          stripe_subscription_id: session.subscription as string,
        })
        .eq('id', userId);
      await avslutaArsabonnemang(supabase, userId);
    }

    const email = session.customer_email;
    const name = session.metadata?.name || '';
    const contactMethod = session.metadata?.contactMethod || 'email';
    const planLabel = formateraPris(price.unit_amount / 100, billingPeriod);

    if (email && arByte) {
      await meddelaByte({ email, name, planLabel });
    } else if (email) {
      await sendWelcomeEmails({ email, name, contactMethod, planLabel });
    }
  }

  if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const subscription = event.data.object as any;
    await supabase
      .from('subscriptions')
      .update({
        status: subscription.status,
        current_period_end: subscription.current_period_end
          ? new Date(subscription.current_period_end * 1000).toISOString()
          : null,
      })
      .eq('stripe_subscription_id', subscription.id);

    // Spegla statusen på profilen (t.ex. canceled → låser appen igen). Den som
    // gått över till årsbetalning ('invoice') rörs inte: annars låser det gamla
    // månadsabonnemanget appen när det avslutas eller nekas.
    const obetald = arObetald(subscription.status);
    await supabase
      .from('profiles')
      .update({ subscription_status: subscription.status, ...(obetald ? {} : { obetald_sedan: null }) })
      .eq('stripe_subscription_id', subscription.id)
      .neq('subscription_status', 'invoice');

    // Månaden räknas från första nekade betalningen, inte från varje nytt försök
    if (obetald) {
      await supabase
        .from('profiles')
        .update({ obetald_sedan: new Date(event.created * 1000).toISOString() })
        .eq('stripe_subscription_id', subscription.id)
        .neq('subscription_status', 'invoice')
        .is('obetald_sedan', null);
    }
  }

  return NextResponse.json({ received: true });
}
