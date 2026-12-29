import { NextRequest, NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { createServerClient } from '@/lib/supabase-server';
import { stripe } from '@/lib/stripe';
import { avslutaArsabonnemang, meddelaByte } from '@/lib/abonnemang';
import { arObetald } from '@/lib/obetald';

/**
 * Årskunden vill betala per månad. Finns ett månadsabonnemang kvar i Stripe
 * fortsätter det, så att kunden inte får två. Annars svarar vi `checkout`, och
 * bytet sker när betalningen är klar (Stripe-webhooken).
 */
export async function POST(req: NextRequest) {
  const user = await userFromRequest(req);
  if (!user?.email) return NextResponse.json({ error: 'Du behöver logga in igen.' }, { status: 401 });

  const supabase = createServerClient();
  const { data: profil } = await supabase
    .from('profiles')
    .select('full_name, subscription_status, stripe_subscription_id')
    .eq('id', user.id)
    .single();
  if (profil?.subscription_status !== 'invoice') {
    return NextResponse.json({ error: 'Du har inget årsabonnemang att byta från.' }, { status: 409 });
  }
  if (!profil.stripe_subscription_id) return NextResponse.json({ checkout: true });

  let status: string;
  try {
    status = (await stripe.subscriptions.retrieve(profil.stripe_subscription_id)).status;
  } catch (err) {
    console.error('[byt-till-manad]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Något gick fel, försök igen.' }, { status: 502 });
  }
  if (!['active', 'trialing'].includes(status) && !arObetald(status)) return NextResponse.json({ checkout: true });

  const { error } = await supabase
    .from('profiles')
    // Är det obetalt börjar månaden kunden har på sig nu
    .update({ subscription_status: status, obetald_sedan: arObetald(status) ? new Date().toISOString() : null })
    .eq('id', user.id);
  if (error) return NextResponse.json({ error: 'Något gick fel, försök igen.' }, { status: 500 });

  await avslutaArsabonnemang(supabase, user.id);
  await meddelaByte({ email: user.email, name: profil.full_name, planLabel: 'Månadsvis (det tidigare månadsabonnemanget fortsätter)' });
  return NextResponse.json({ klart: true });
}
