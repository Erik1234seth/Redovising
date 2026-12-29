import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { kunderMedSvar, vackSvaren } from '@/lib/kundfragor/svar';
import { skickaPaminnelser } from '@/lib/kundfragor/utskick';
import { paminnOmBokslut } from '@/lib/bokslut/svar';

/**
 * En gång om dygnet: påminn kunder som inte svarat på sina frågor, också dem
 * inför bokslutet, och ta hand om svar som kön av någon anledning missat.
 * `?torr=1` visar vilka som skulle påminnas utan att skicka något.
 */
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Obehörig' }, { status: 401 });
  }
  const torrkorning = request.nextUrl.searchParams.get('torr') === '1';
  try {
    const supabase = createServerClient();
    const missade = await kunderMedSvar(supabase);
    if (!torrkorning) for (const userId of missade) await vackSvaren(userId, 0);
    const paminnelser = await skickaPaminnelser(supabase, { torrkorning });
    const bokslut = await paminnOmBokslut(supabase, { torrkorning });
    const fel = [...paminnelser.fel, ...bokslut.fel];
    if (fel.length) console.error('[cron/kundfragor]', fel.join(' | '));
    return NextResponse.json({ missade: missade.length, ...paminnelser, bokslut });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[cron/kundfragor]', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
