import { NextRequest, NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { stripe } from '@/lib/stripe';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  // Portalen visar fakturor och kan avsluta abonnemanget: bara för kunden själv
  const user = await userFromRequest(req);
  if (!user?.email) return NextResponse.json({ error: 'Du behöver logga in igen.' }, { status: 401 });

  const { data: subscription } = await supabase
    .from('subscriptions')
    .select('stripe_customer_id')
    .eq('email', user.email)
    // En kund kan ha flera rader, och årsabonnemanget finns inte i Stripe
    .not('stripe_customer_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!subscription?.stripe_customer_id) {
    return NextResponse.json({ error: 'Ingen prenumeration hittades' }, { status: 404 });
  }

  // Tillbaka dit kunden kom ifrån: appen eller den vanliga webbplatsen
  const origin = req.headers.get('origin') || req.nextUrl.origin;
  const iAppen = new URL(origin).hostname.startsWith('app.');

  const session = await stripe.billingPortal.sessions.create({
    customer: subscription.stripe_customer_id,
    return_url: iAppen ? `${origin}/` : `${process.env.NEXT_PUBLIC_SITE_URL}/account`,
  });

  return NextResponse.json({ url: session.url });
}
