import { NextRequest, NextResponse } from 'next/server';
import { FLODESPROMPTER, type Flodesprompt } from '@regelverk/las';
import { hamtaFlodesprompter } from '@/lib/flodesprompt';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Prompten i Flöde: hur AI:n läser underlagen och bokför.
 *
 *   GET   { prompter: [{ del, versioner }] }, versionerna nyast först
 *   POST  { del, text, version } sparar en ny version, som gäller från nästa
 *         körning. `version` är den som var öppen, så att två som ändrar
 *         samtidigt inte skriver över varandra.
 */

const MAX_TECKEN = 60_000;
const fel = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET() {
  try {
    return NextResponse.json({ prompter: await hamtaFlodesprompter(createServerClient()) });
  } catch (err) {
    return fel(err instanceof Error ? err.message : String(err), 500);
  }
}

export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  const del = b.del as Flodesprompt;
  const text = typeof b.text === 'string' ? b.text.replaceAll('\r', '').trim() : '';
  if (!FLODESPROMPTER.includes(del)) return fel('Okänd prompt');
  if (!text) return fel('Prompten får inte vara tom');
  if (text.length > MAX_TECKEN) return fel(`Texten är för lång (högst ${MAX_TECKEN} tecken)`);
  const supabase = createServerClient();
  try {
    const nu = (await hamtaFlodesprompter(supabase)).find((p) => p.del === del)!.versioner[0];
    if (nu.version !== (b.version ?? null)) return fel('Någon annan har ändrat prompten sedan du öppnade den. Kopiera din text, öppna rutan igen och lägg in ändringen.', 409);
    const { error } = await supabase.from('ai_prompt').insert({ del, text });
    return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
  } catch (err) {
    return fel(err instanceof Error ? err.message : String(err), 500);
  }
}
