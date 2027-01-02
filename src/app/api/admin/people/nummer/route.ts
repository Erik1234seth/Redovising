import { NextResponse } from 'next/server';
import { soknummer, sokProfiler } from '@/lib/nummersok';
import { createServerClient } from '@/lib/supabase-server';

// POST håller personnumret borta från URL och webbhistorik.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const nr = soknummer(body?.nummer);
  if (!nr) return NextResponse.json({ error: 'Ange 10 eller 12 siffror.' }, { status: 400 });
  try {
    const traffar = await sokProfiler(createServerClient(), nr);
    return NextResponse.json({ traffar }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Kunde inte söka på numret.' }, { status: 500 });
  }
}
