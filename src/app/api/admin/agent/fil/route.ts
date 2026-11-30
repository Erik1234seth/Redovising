import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { EjLasbar, gorOmFil, type Omgjord } from '@/lib/agent/filer';
import type { Bifogad } from '@/lib/agent/ko';

/**
 * En fil som bifogas i chatten med medarbetaren.
 *
 * OpenAIs Agents API tar bara text och bilder i meddelanden, så filen görs om
 * här (gorOmFil i @/lib/agent/filer) och sparas i agent_bilagor tills
 * meddelandet skickas (innehall() i @/lib/agent/ko läser den).
 */
export const maxDuration = 60;

const MAX_BYTE = 4 * 1024 * 1024; // Vercel tar emot högst 4,5 MB per anrop

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const fil = form?.get('fil');
  if (!(fil instanceof File)) return NextResponse.json({ error: 'Ingen fil skickades' }, { status: 400 });
  if (fil.size > MAX_BYTE) return NextResponse.json({ error: `${fil.name} är för stor (högst 4 MB).` }, { status: 413 });

  const namn = (fil.name || 'fil').slice(0, 150);
  let omgjord: Omgjord;
  try {
    omgjord = await gorOmFil(Buffer.from(await fil.arrayBuffer()), namn, fil.type);
  } catch (err) {
    if (err instanceof EjLasbar) {
      return NextResponse.json({ error: `${namn} går inte att bifoga. Bilder, PDF, Excel, CSV, textfiler och zip går bra.` }, { status: 415 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 422 });
  }

  const { data: rad, error } = await createServerClient().from('agent_bilagor')
    .insert({ namn, typ: omgjord.typ, text: omgjord.text, bilder: omgjord.bilder })
    .select('id')
    .single();
  if (error || !rad) return NextResponse.json({ error: error?.message ?? 'Kunde inte spara filen' }, { status: 500 });

  const svar: Bifogad = { file_id: rad.id as string, namn, typ: omgjord.typ };
  return NextResponse.json(svar);
}
