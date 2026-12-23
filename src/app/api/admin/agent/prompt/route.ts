import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { agentPa } from '@/lib/agent/brytare';
import { hamtaPrompten, PROMPTDELAR, tillfalligRegel, type Promptdel } from '@/lib/agent/instruktioner';

/**
 * Ändra prompt i inkorgen: AI-medarbetarens prompt i tre delar.
 *
 * GET  → { delar, tillfallig }
 * POST { del, text, version } → sparar en ny version, som gäller från nästa
 *      körning. `version` är den som var öppen, så att två som ändrar
 *      samtidigt inte skriver över varandra.
 */

const MAX_TECKEN = 60_000;
const fel = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET() {
  if (!agentPa()) return fel('AI-medarbetaren är avstängd, så utkasten skrivs med en annan prompt.', 409);
  try {
    return NextResponse.json({ delar: await hamtaPrompten(), tillfallig: tillfalligRegel() });
  } catch (err) {
    return fel(err instanceof Error ? err.message : String(err), 500);
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const del = body.del as Promptdel;
  const text = typeof body.text === 'string' ? body.text.replace(/\r/g, '').trim() : '';
  if (!PROMPTDELAR.includes(del)) return fel('Okänd del av prompten');
  if (!text) return fel('Prompten får inte vara tom');
  if (text.length > MAX_TECKEN) return fel(`Texten är för lång (högst ${MAX_TECKEN} tecken)`);

  try {
    const nu = (await hamtaPrompten()).find((p) => p.del === del)!;
    if (nu.version !== (body.version ?? null)) {
      return fel('Någon annan har ändrat prompten sedan du öppnade den. Kopiera din text, öppna rutan igen och lägg in ändringen.', 409);
    }
    const { error } = await createServerClient().from('ai_prompt').insert({ del, text });
    return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
  } catch (err) {
    return fel(err instanceof Error ? err.message : String(err), 500);
  }
}
