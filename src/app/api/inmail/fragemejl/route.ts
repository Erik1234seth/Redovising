import { NextResponse, after } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { forberedAlla } from '@/lib/kundfragor/skriv';

/**
 * Dygnets frågor till kunderna: förslag i Flöde om allt vi behöver svar på och
 * inte frågat om än (@/lib/kundfragor). Byrån granskar och skickar dem där.
 * Det mesta skrivs redan när körningen i Flöde är klar; här kommer det som
 * missats och fakturorna som passerat förfallodagen.
 *
 * Anropas kl 18 av Apps Script (fragemejl.gs) — Vercel-planens två cron-jobb
 * är tagna. Svarar direkt och skriver frågorna efteråt, eftersom Apps Script
 * inte väntar så länge som AI:n behöver.
 */
export const maxDuration = 800;

export async function POST(request: Request) {
  if (request.headers.get('x-inmail-secret') !== process.env.INMAIL_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  after(async () => {
    try {
      const res = await forberedAlla(createServerClient());
      console.log(`[fragemejl] ${res.fragor} nya frågor till ${res.kunder} kunder${res.fel.length ? `, fel: ${res.fel.join(' | ')}` : ''}`);
    } catch (e) {
      console.error('[fragemejl] körningen avbröts:', e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ ok: true });
}
