import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { synkaRegelverk } from '@/lib/regelark-synk';

export const maxDuration = 50;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) {
    return NextResponse.json({ error: 'Obehörig' }, { status: 401 });
  }
  try {
    return NextResponse.json(await synkaRegelverk(createServerClient()));
  } catch (e) {
    // Googles felobjekt kan innehålla anropsdata. Logga aldrig hela objektet.
    console.error('[cron/regelverk]', e instanceof Error ? e.message : 'Okänt fel');
    return NextResponse.json({ error: 'Kunde inte synka regelverket' }, { status: 500 });
  }
}
