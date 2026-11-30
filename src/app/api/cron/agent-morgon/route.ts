import { NextResponse } from 'next/server';
import { agentPa } from '@/lib/agent/brytare';
import { korKo, laggJobb } from '@/lib/agent/ko';

/**
 * Morgonrundan för AI-medarbetaren: ett jobb som går igenom alla kunder och
 * slutar med en sammanfattning till Erik och pappa (visas på Översikt).
 * Vardagar 05:00 UTC, alltså 06 eller 07 svensk tid.
 *
 * Kör också kön en gång, ifall något blivit liggande.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Obehörig' }, { status: 401 });
  }
  if (!agentPa()) return NextResponse.json({ ok: true, avstangd: true });

  // Hobby-planens crons får inte styras till veckodagar för hand i alla lägen — hoppa över helgen här
  const dag = new Date().toLocaleDateString('en-US', { timeZone: 'Europe/Stockholm', weekday: 'short' });
  if (dag === 'Sat' || dag === 'Sun') return NextResponse.json({ ok: true, helg: true });

  const id = await laggJobb({ typ: 'morgon' });
  const ko = await korKo(Date.now() + 270_000);
  return NextResponse.json({ ok: true, jobb: id, ...ko });
}
