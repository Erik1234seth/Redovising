import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { userFromRequest } from '@/lib/auth-user';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  const user = await userFromRequest(req);
  if (!user?.email) return NextResponse.json({ error: 'Du behöver logga in igen.' }, { status: 401 });

  const { data } = await supabase
    .from('subscriptions')
    .select('status, billing_period, current_period_end, price_id, pris_kr')
    .eq('email', user.email)
    .order('created_at', { ascending: false });

  // Har kunden bytt upplägg går det som gäller före det avslutade
  const gallande = data?.find((s) => s.status !== 'canceled') ?? data?.[0];
  return NextResponse.json({ subscription: gallande ?? null });
}
