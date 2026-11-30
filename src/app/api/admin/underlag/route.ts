import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { flyttaUnderlag, raderaUnderlag } from '@/lib/underlag/agent-andringar';

/**
 * Knapparna för ett underlag i personkortet: flytta mellan underlagen och
 * övriga filer (PATCH { id, sortering }) och radera (DELETE).
 */

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

/** Flyttar ett underlag mellan underlagen och övriga filer. */
export async function PATCH(request: NextRequest) {
  try {
    const { id, sortering } = await request.json();
    if (!id) return NextResponse.json({ error: 'id krävs' }, { status: 400 });
    return flytta(getSupabase(), id, sortering);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internt fel';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Erik flyttar en fil själv. Det gäller sedan före AI-avläsningens bedömning. */
async function flytta(supabase: ReturnType<typeof getSupabase>, id: string, sortering: unknown) {
  if (sortering !== 'underlag' && sortering !== 'ovrigt') {
    return NextResponse.json({ error: 'sortering måste vara underlag eller ovrigt' }, { status: 400 });
  }
  try {
    await flyttaUnderlag(supabase, id, sortering);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

/**
 * Raderar ett eller flera underlag — både filerna i bucketen och raderna.
 * Tar `id` för ett, `ids` för flera markerade.
 *
 * Filerna tas bort först. Går det sedan snett med raderna ligger de kvar som
 * "Filen saknas i lagringen" och kan raderas igen, i stället för att filerna
 * blir liggande i bucketen utan att någon ser dem.
 */
export async function DELETE(request: NextRequest) {
  try {
    const { id, ids } = await request.json();
    const lista: string[] = Array.isArray(ids) ? ids.filter((v) => typeof v === 'string') : id ? [id] : [];
    if (lista.length === 0) return NextResponse.json({ error: 'id krävs' }, { status: 400 });

    await raderaUnderlag(getSupabase(), lista);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internt fel';
    console.error('[admin/underlag DELETE]', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
