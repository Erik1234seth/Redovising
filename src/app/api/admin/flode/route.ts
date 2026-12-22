import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { underlagAttKora } from '@/lib/kontering/omgang/prov';
import { antalIGranska } from '@/lib/kontering/omgang/korningar';
import { obetaldaFakturor } from '@/lib/kontering/kontantfaktura';
import { kunderMedAppdata, synkaAppdata } from '@/lib/underlag/appdata';
import type { Provrad } from '@/lib/kontering/omgang/prov';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FlodeKund } from '@/lib/admin-types';
import { tolkaBetalsatt } from '@/lib/kontering/betalsatt';
import { kopplaLosaTillKonto } from '@/lib/underlag/koppla-konto';

export const maxDuration = 60;

/**
 * Kunderna till Flöde i toppmenyn: alla med ett konto, även de som inte
 * skickat in något underlag än.
 *
 * GET → { kunder: FlodeKund[] }, sorterade på flest nya underlag, sedan flest
 * att granska, sedan senast inskickat underlag; kunder utan underlag sist. `nya` räknas som
 * knappen "Kör nya" i Flöde gör (`underlagAttKora`): filer som aldrig körts,
 * eller där kunden skickat något nytt sedan senaste körningen. `granska` är
 * transaktionerna i fliken Granska, även de som väntar på betalning, räknade ur samma körningar som Flöde visar
 * (de 100 senaste raderna per kund, se /api/admin/kontering-prov).
 */

type Korningsrad = Pick<Provrad, 'korning' | 'status' | 'jamfor_med' | 'underlag_ids' | 'filer' | 'resultat'> & { user_id: string };

/** Alla kunders körningar, nyast först, högst 100 rader per kund som i Flöde. */
async function lasKorningar(supabase: SupabaseClient): Promise<Map<string, Korningsrad[]>> {
  const ut = new Map<string, Korningsrad[]>();
  for (let fran = 0; ; fran += 500) {
    const { data, error } = await supabase.from('kontering_prov')
      .select('user_id, korning, status, jamfor_med, underlag_ids, filer, resultat')
      .is('jamfor_med', null).order('created_at', { ascending: false }).order('del').range(fran, fran + 499);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Korningsrad[]) {
      const lista = ut.get(r.user_id) ?? [];
      if (lista.length < 100) lista.push(r);
      ut.set(r.user_id, lista);
    }
    if ((data ?? []).length < 500) return ut;
  }
}

/**
 * Namnet som det skrevs i en förfrågan, lite städat: bara delen före " | "
 * (en del skriver en slogan efter), och ord med bara små bokstäver får stor
 * första bokstav ("Thomas hahn" → "Thomas Hahn").
 */
function snyggtNamn(namn: string): string {
  return namn.split(' | ')[0].trim().replace(/\s+/g, ' ')
    .split(' ').map((o) => o === o.toLowerCase() ? o.charAt(0).toUpperCase() + o.slice(1) : o).join(' ');
}

/**
 * Personens namn före företagets. Är personnamnet samma som företagsnamnet
 * bortsett från stora och små bokstäver står profilens stavning.
 */
function valjNamn(fulltNamn: string | null | undefined, personnamn: string | null | undefined, foretag: string | null | undefined): string {
  const f = foretag?.trim().replace(/\s+/g, ' ') || '';
  const n = fulltNamn?.trim() || personnamn || '';
  if (n && f && n.toLowerCase() === f.toLowerCase()) return f;
  return n || f;
}

export async function GET() {
  try {
    const supabase = createServerClient();
    // Filer som kom innan kunden fick konto, eller från en adress som kopplats
    // senare, flyttas till kontot först — annars syns de inte här
    await kopplaLosaTillKonto(supabase).catch((err) =>
      console.error('[admin/flode] lösa filer:', err instanceof Error ? err.message : err));
    // Kunder med bara fakturor eller registreringar i appen får sina appfiler
    // först, så att de syns här (underlagAttKora nedan synkar övriga)
    const medAppdata = await kunderMedAppdata(supabase).catch(() => [] as string[]);
    await Promise.all(medAppdata.map((id) => synkaAppdata(supabase, id).catch((err) =>
      console.error(`[admin/flode] appdata för ${id}:`, err instanceof Error ? err.message : err))));
    // Supabase ger högst 1000 rader per fråga, så underlagen läses i sidor
    const perKund = new Map<string, { underlag: number; senast: string }>();
    for (let fran = 0; ; fran += 1000) {
      const { data: rader, error } = await supabase
        .from('bokforing_underlag')
        .select('user_id, created_at')
        .not('user_id', 'is', null)
        .order('created_at', { ascending: false })
        .order('id')
        .range(fran, fran + 999);
      if (error) throw new Error(error.message);
      for (const r of rader ?? []) {
        const k = perKund.get(r.user_id);
        if (k) k.underlag += 1;
        else perKund.set(r.user_id, { underlag: 1, senast: r.created_at });
      }
      if ((rader ?? []).length < 1000) break;
    }
    const { data: profiler, error: profilfel } = await supabase.from('profiles')
      .select('id, email, full_name, company_name, ombud_klart_at, moms_period, redovisningsmetod, start_ar, verksamhet, har_foretagskonto');
    if (profilfel) throw new Error(profilfel.message);
    const profil = new Map((profiler ?? []).map((p) => [p.id, p]));
    const ids = [...new Set([...profil.keys(), ...perKund.keys()])];
    if (!ids.length) return NextResponse.json({ kunder: [] });

    const [nya, korningar, vantar, { data: banker }, { data: forfragningar }, { data: moten }] = await Promise.all([
      Promise.all(ids.map((id) => perKund.has(id) ? underlagAttKora(supabase, id).then((l) => l.length).catch(() => 0) : 0)),
      lasKorningar(supabase),
      obetaldaFakturor(supabase).then((l) => new Set(l.filter((t) => !t.iBokslutet).map((t) => t.id))).catch((err) => {
        console.error('[admin/flode] obetalda fakturor:', err instanceof Error ? err.message : err);
        return new Set<string>();
      }),
      supabase.from('bank_kopplingar').select('user_id').in('user_id', ids).eq('status', 'aktiv').gt('giltig_till', new Date().toISOString()),
      supabase.from('contact_requests').select('name, email').not('name', 'is', null).not('email', 'is', null).order('created_at'),
      supabase.from('meetings').select('name, email').not('name', 'is', null).not('email', 'is', null).order('created_at'),
    ]);
    const medBank = new Set((banker ?? []).map((b) => b.user_id));
    // Personens namn: profilen har oftast bara företaget, så som i personkortet
    // gäller det första namnet från en förfrågan eller mötesbokning
    const personnamn = new Map<string, string>();
    for (const r of [...(forfragningar ?? []), ...(moten ?? [])]) {
      const epost = r.email.trim().toLowerCase();
      const namn = snyggtNamn(r.name);
      if (namn && !personnamn.has(epost)) personnamn.set(epost, namn);
    }

    const kunder: FlodeKund[] = ids.map((userId, i) => {
      const p = profil.get(userId);
      const epost = p?.email?.trim().toLowerCase() || null;
      return {
        userId,
        key: epost ? `e:${epost}` : null,
        namn: valjNamn(p?.full_name, epost ? personnamn.get(epost) : null, p?.company_name) || epost || 'Okänd kund',
        foretag: p?.company_name?.trim().replace(/\s+/g, ' ') || null,
        epost,
        underlag: perKund.get(userId)?.underlag ?? 0,
        nya: nya[i],
        granska: antalIGranska(korningar.get(userId) ?? [], vantar),
        senast: perKund.get(userId)?.senast ?? null,
        bank: medBank.has(userId),
        ombud: !!p?.ombud_klart_at,
        saknas: [
          !p?.moms_period && 'momsperiod',
          !p?.redovisningsmetod && 'bokföringsmetod',
          !p?.start_ar && 'startår',
          !p?.verksamhet?.trim() && 'verksamhet',
          !tolkaBetalsatt(p?.har_foretagskonto) && 'betalar via',
        ].filter((x): x is string => !!x),
      };
    });
    kunder.sort((a, b) => b.nya - a.nya || b.granska - a.granska || (b.senast ?? '').localeCompare(a.senast ?? '') || a.namn.localeCompare(b.namn, 'sv'));
    return NextResponse.json({ kunder });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Internt fel' }, { status: 500 });
  }
}
