import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { arUuid } from '@/lib/agent/verktyg/person';
import { filkunder, kundfiler } from '@/lib/agent/kundfiler';

/**
 * Kundernas filer i chatten med medarbetaren.
 *
 * GET                → { kunder, filer }: alla kunder och de senaste filerna
 * GET ?sok=          → { filer }: sökning bland alla kunders filer
 * GET ?kund=<id>     → { filer }: en kunds filer
 * GET ?id=<underlag> → { fil }: en fil, till förhandsvisningen
 */

const ANTAL_ALLA = 40;

export async function GET(request: Request) {
  const sok = new URL(request.url).searchParams;
  const supabase = createServerClient();
  try {
    const id = sok.get('id');
    if (id) {
      const [fil] = arUuid(id) ? await kundfiler(supabase, { id }) : [];
      return fil ? NextResponse.json({ fil }) : NextResponse.json({ error: 'Filen finns inte längre.' }, { status: 404 });
    }
    const kund = sok.get('kund');
    if (kund) {
      if (!arUuid(kund)) return NextResponse.json({ error: 'Okänd kund' }, { status: 400 });
      return NextResponse.json({ filer: await kundfiler(supabase, { kund }) });
    }
    const text = sok.get('sok')?.trim();
    if (text) return NextResponse.json({ filer: await kundfiler(supabase, { sok: text, antal: ANTAL_ALLA }) });
    const [kunder, filer] = await Promise.all([filkunder(supabase), kundfiler(supabase, { antal: ANTAL_ALLA })]);
    return NextResponse.json({ kunder, filer });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
