import { NextResponse, after } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { fragaIgen } from '@/lib/kundfragor/skriv';

/**
 * Frågar igen om fakturor kunden för en månad sedan sa inte var betalda: förslag
 * i Flöde som byrån granskar och skickar. Alla nya frågor skriver Flöde när
 * underlagen läses (@/lib/kundfragor/skriv).
 *
 * Anropas kl 18 av Apps Script (fragemejl.gs) — Vercel-planens två cron-jobb
 * är tagna. Svarar direkt och skriver frågorna efteråt.
 */
export const maxDuration = 800;

export async function POST(request: Request) {
  if (request.headers.get('x-inmail-secret') !== process.env.INMAIL_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  after(async () => {
    try {
      const res = await fragaIgen(createServerClient());
      console.log(`[fragemejl] ${res.fragor} nya frågor till ${res.kunder} kunder${res.fel.length ? `, fel: ${res.fel.join(' | ')}` : ''}`);
    } catch (e) {
      console.error('[fragemejl] körningen avbröts:', e instanceof Error ? e.message : e);
    }
  });
  return NextResponse.json({ ok: true });
}
