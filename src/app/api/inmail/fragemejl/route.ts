import { NextResponse, after } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { fragaOmBetalningar } from '@/lib/kundfragor/skriv';

/**
 * Dygnets frågor till kunderna om fakturor som passerat förfallodagen utan att
 * betalningen syns: förslag i Flöde som byrån granskar och skickar. De andra
 * frågorna skriver Flöde när underlagen läses (@/lib/kundfragor/skriv).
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
      const res = await fragaOmBetalningar(createServerClient());
      console.log(`[fragemejl] ${res.fragor} nya frågor till ${res.kunder} kunder${res.fel.length ? `, fel: ${res.fel.join(' | ')}` : ''}`);
    } catch (e) {
      console.error('[fragemejl] körningen avbröts:', e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ ok: true });
}
