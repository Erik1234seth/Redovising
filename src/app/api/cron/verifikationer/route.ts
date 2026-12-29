import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { bokforAvgifter, kunderMedAvgift } from '@/lib/avgift/bokfor';
import { synkaEgnaFakturor } from '@/lib/avgift/egen-faktura';
import { synkaStripe } from '@/lib/avgift/stripe';
import { raknaAllaBokslut } from '@/lib/bokslut/rad';
import { bokforForfallna } from '@/lib/kontering/preliminar';
import { stripe } from '@/lib/stripe';

/**
 * Bokför klara konteringar som inte gick att bokföra direkt, en gång om
 * dygnet. Se `@/lib/kontering/preliminar`. Först läggs vår egen avgift in hos
 * kunderna: det som betalats i Stripe och årsfakturorna (`@/lib/avgift`).
 * Sist räknas det som krävs för bokslutet om (`@/lib/bokslut/rad`).
 *
 * 04:00 UTC är 06:00 svensk sommartid.
 */
export const maxDuration = 300;

/** Så långt tillbaka fakturorna i Stripe läses varje natt. */
const STRIPE_DAGAR = 60;

/** Ett fel här stoppar inte resten av bokföringen. */
async function avgifter(supabase: ReturnType<typeof createServerClient>) {
  const fel: string[] = [];
  const forsok = async (vad: string, gor: () => Promise<string[]>) => {
    try { fel.push(...(await gor()).map((f) => `${vad}: ${f}`)); } catch (err) { fel.push(`${vad}: ${err instanceof Error ? err.message : String(err)}`); }
  };
  await forsok('Stripe', async () => (await synkaStripe(supabase, stripe, new Date(Date.now() - STRIPE_DAGAR * 86_400_000))).fel);
  await forsok('årsfakturor', () => synkaEgnaFakturor(supabase));
  await forsok('avgifter', async () => {
    for (const userId of await kunderMedAvgift(supabase)) await forsok(`avgifter ${userId}`, async () => (await bokforAvgifter(supabase, userId)).fel);
    return [];
  });
  return fel;
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Obehörig' }, { status: 401 });
  }

  try {
    const supabase = createServerClient();
    const avgiftsfel = await avgifter(supabase);
    const resultat = await bokforForfallna(supabase);
    resultat.fel.push(...avgiftsfel);
    resultat.fel.push(...await raknaAllaBokslut(supabase).then((r) => r.fel, (err) => [`bokslut: ${err instanceof Error ? err.message : String(err)}`]));
    if (resultat.fel.length) console.error('[cron/verifikationer]', resultat.fel.join('\n'));
    return NextResponse.json(resultat);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
