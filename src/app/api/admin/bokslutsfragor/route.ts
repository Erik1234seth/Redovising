import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { bokslutsoversikt, byransVy, doljFraga, forhandsvisaBokslut, skickaBokslutsfragor } from '@/lib/bokslut/svar';

/**
 * Frågorna inför bokslutet, i bokslutsfliken och på sidan Bokslut (@/lib/bokslut).
 *
 *   GET                      alla kunder med hur långt de kommit
 *   GET ?userId=             frågorna med skäl och svar
 *   GET ?userId=&visa=kund   mejlet och frågorna som kunden får dem
 *   POST { userId }          mejlar länken till kunden
 *   PATCH { userId, id, dold }  tar bort en fråga för kunden, eller lägger tillbaka den
 */
export const maxDuration = 60;

function fel(err: unknown, status = 500) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[admin/bokslutsfragor]', message);
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId');
  try {
    const supabase = createServerClient();
    if (!userId) return NextResponse.json(await bokslutsoversikt(supabase));
    return NextResponse.json(request.nextUrl.searchParams.get('visa') === 'kund' ? await forhandsvisaBokslut(supabase, userId) : await byransVy(supabase, userId));
  } catch (err) {
    return fel(err);
  }
}

export async function POST(request: NextRequest) {
  const { userId } = await request.json().catch(() => ({})) as { userId?: string };
  if (!userId) return fel('userId saknas', 400);
  try {
    return NextResponse.json(await skickaBokslutsfragor(createServerClient(), userId));
  } catch (err) {
    return fel(err);
  }
}

export async function PATCH(request: NextRequest) {
  const { userId, id, dold } = await request.json().catch(() => ({})) as { userId?: string; id?: string; dold?: boolean };
  if (!userId || !id || typeof dold !== 'boolean') return fel('userId, id och dold krävs', 400);
  try {
    await doljFraga(createServerClient(), userId, id, dold);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fel(err);
  }
}
