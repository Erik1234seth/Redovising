import { NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { createServerClient } from '@/lib/supabase-server';
import { avlasUnderlag, svaraPaAvlasning } from '@/lib/underlag/avlas';

/**
 * Sammanfattningen i mobilappen, direkt efter att kunden skannat.
 *
 * POST  { id }              läser av underlaget, svarar { avlasning } (null för t.ex. Excel)
 * PATCH { id, kommentar? }  kunden säger att det stämmer, eller skriver vad som är fel
 *
 * Underlaget är redan sparat när appen anropar, så ett fel här tappar ingenting.
 */
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function las(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return { svar: NextResponse.json({ error: 'Inte inloggad' }, { status: 401 }) };
  const body = await request.json().catch(() => null) as { id?: unknown; kommentar?: unknown } | null;
  if (typeof body?.id !== 'string' || !UUID.test(body.id)) return { svar: NextResponse.json({ error: 'Underlaget saknas' }, { status: 400 }) };
  return { user, id: body.id, kommentar: typeof body.kommentar === 'string' ? body.kommentar.trim().slice(0, 1000) || null : null };
}

export async function POST(request: Request) {
  const a = await las(request);
  if (a.svar) return a.svar;
  try {
    return NextResponse.json({ avlasning: await avlasUnderlag(createServerClient(), a.user.id, a.id) });
  } catch (err) {
    console.error('[avlas]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Det gick inte att läsa av just nu.' }, { status: 502 });
  }
}

export async function PATCH(request: Request) {
  const a = await las(request);
  if (a.svar) return a.svar;
  try {
    await svaraPaAvlasning(createServerClient(), a.user.id, a.id, a.kommentar);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[avlas svar]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Det gick inte att spara. Försök igen.' }, { status: 500 });
  }
}
