import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { allaVarden, ARMEJL, importeraMottagare } from '@/lib/kampanj-import';
import {
  byggMejl, KAMPANJ_FRAN, KAMPANJ_SVAR_TILL, lasInstallningar, namnForst, skickaKampanjmejl, varforInte,
} from '@/lib/kampanj';

/**
 * Mejlutskicket i adminpanelen (/admin/kampanj). Se @/lib/kampanj.
 *
 * GET               → inställningar, siffror, de som öppnat men inte svarat, och felen
 * POST (fil)        → läs in mottagare från en Excel-fil
 * POST spara        → takt, tidsfönster, ämne, text, start och paus
 * POST forhandsvisa → mejlet som det ser ut för en mottagare, utan att spara
 * POST test         → ett testmejl med texten i rutorna, utan att spara
 * POST ringlistan   → valda mottagare läggs i ringlistan
 * POST avregistrera → en mottagare tas bort ur utskicket för hand (svarade "nej tack")
 */

type Supabase = ReturnType<typeof createServerClient>;
const fel = (error: string, status = 400) => NextResponse.json({ error }, { status });

const STATUSAR = ['vantar', 'skickar', 'skickad', 'studsad', 'anmald', 'avregistrerad', 'fel'] as const;

/** En påhittad mottagare till förhandsvisningen och testmejlet. */
const TESTMOTTAGARE = { id: 'test', email: '', namn: 'Svensson, Anna', token: '00000000-0000-0000-0000-000000000000' };

async function siffror(supabase: Supabase) {
  const tabell = () => supabase.from('kampanj_mottagare').select('id', { count: 'exact', head: true });
  const [perStatus, levererade, oppnade, klickade, svarat] = await Promise.all([
    Promise.all(STATUSAR.map((s) => tabell().eq('status', s))),
    tabell().not('levererad_at', 'is', null),
    tabell().not('oppnad_at', 'is', null),
    tabell().not('klickad_at', 'is', null),
    tabell().not('svarat_at', 'is', null),
  ]);
  const fel = [...perStatus, levererade, oppnade, klickade, svarat].find((r) => r.error)?.error;
  if (fel) throw new Error(fel.message);
  const status = Object.fromEntries(STATUSAR.map((s, i) => [s, perStatus[i].count ?? 0])) as Record<typeof STATUSAR[number], number>;
  return {
    ...status,
    totalt: Object.values(status).reduce((a, b) => a + b, 0),
    levererade: levererade.count ?? 0,
    oppnade: oppnade.count ?? 0,
    klickade: klickade.count ?? 0,
    svarat: svarat.count ?? 0,
  };
}

export async function GET() {
  const supabase = createServerClient();
  try {
    const [inst, tal, uppfoljning, fellista] = await Promise.all([
      lasInstallningar(supabase),
      siffror(supabase),
      // Öppnat eller klickat, inte svarat, inte avregistrerat och inte redan i ringlistan
      supabase.from('kampanj_mottagare')
        .select('id, email, namn, telefon, ort, oppnad_at, klickad_at')
        .eq('status', 'skickad').not('oppnad_at', 'is', null).is('svarat_at', null).is('till_ringlistan_at', null)
        .order('klickad_at', { ascending: false, nullsFirst: false }).order('oppnad_at', { ascending: false }).limit(500),
      supabase.from('kampanj_mottagare').select('id, email, namn, fel, status')
        .or('status.eq.fel,and(status.eq.vantar,fel.not.is.null)').order('created_at').limit(50),
    ]);
    if (uppfoljning.error) throw new Error(uppfoljning.error.message);
    if (fellista.error) throw new Error(fellista.error.message);
    return NextResponse.json({
      installningar: inst,
      hinder: varforInte(inst),
      fran: KAMPANJ_FRAN,
      svarTill: KAMPANJ_SVAR_TILL,
      siffror: tal,
      uppfoljning: (uppfoljning.data ?? []).map((r) => ({ ...r, namn: namnForst(r.namn) })),
      fel: fellista.data ?? [],
    });
  } catch (e) {
    return fel(e instanceof Error ? e.message : 'Internt fel', 500);
  }
}

const klockslag = (v: unknown) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : null);

export async function POST(request: NextRequest) {
  const supabase = createServerClient();
  try {
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const fil = (await request.formData().catch(() => null))?.get('fil');
      if (!(fil instanceof File)) return fel('Ingen fil skickades');
      try { return NextResponse.json({ ok: true, ...(await importeraMottagare(supabase, await fil.arrayBuffer())) }); }
      catch (e) { return fel(e instanceof Error ? e.message : 'Importen misslyckades'); }
    }

    const body = await request.json().catch(() => ({}));
    const amne = typeof body.amne === 'string' ? body.amne : '';
    const text = typeof body.text === 'string' ? body.text : '';

    switch (body.action) {
      case 'spara': {
        const andring: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if ('aktiv' in body) {
          andring.aktiv = !!body.aktiv;
          if (body.aktiv) andring.paus_orsak = null;
        }
        if ('intervall_minuter' in body) {
          const n = Math.round(Number(body.intervall_minuter));
          if (!(n >= 1 && n <= 120)) return fel('Intervallet ska vara mellan 1 och 120 minuter');
          andring.intervall_minuter = n;
        }
        for (const k of ['start_tid', 'slut_tid'] as const) {
          if (!(k in body)) continue;
          const t = klockslag(body[k]);
          if (!t) return fel('Klockslaget ska skrivas som 08:00');
          andring[k] = t;
        }
        if ('bara_vardagar' in body) andring.bara_vardagar = !!body.bara_vardagar;
        if ('amne' in body) andring.amne = amne.trim();
        if ('text' in body) andring.text = text.trim();

        if (andring.aktiv) {
          const inst = { ...(await lasInstallningar(supabase)), ...andring };
          if (!String(inst.amne).trim() || !String(inst.text).trim()) return fel('Skriv ämne och text innan utskicket startas');
        }
        const { error } = await supabase.from('kampanj_installningar').update(andring).eq('id', 1);
        return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
      }

      case 'forhandsvisa':
        return NextResponse.json(byggMejl({ amne, text }, TESTMOTTAGARE));

      case 'test': {
        const till = String(body.till ?? '').trim().toLowerCase();
        if (!ARMEJL.test(till)) return fel('Skriv en giltig mejladress');
        if (!amne.trim() || !text.trim()) return fel('Skriv ämne och text först');
        await skickaKampanjmejl({ amne: `[Test] ${amne}`, text }, TESTMOTTAGARE, till);
        return NextResponse.json({ ok: true });
      }

      case 'ringlistan': {
        const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
        if (!ids.length) return fel('Välj minst en');
        const { data: valda, error } = await supabase.from('kampanj_mottagare')
          .select('id, email, namn, telefon, bransch, ort, oppnad_at, klickad_at').in('id', ids);
        if (error) return fel(error.message, 500);

        // Redan i ringlistan (samma mejl eller telefon) läggs inte in igen
        const siffror = (t: unknown) => String(t ?? '').replace(/\D/g, '');
        const [mejlIListan, telIListan] = await Promise.all([
          allaVarden(supabase, 'ringlista'),
          allaVarden(supabase, 'ringlista', 'telefon'),
        ]);
        const kanda = new Set([...mejlIListan, ...[...telIListan].map(siffror)]);
        const datum = (d: string | null) => (d ? d.slice(0, 10) : '');
        const nya = (valda ?? []).filter((v) => !kanda.has(v.email) && !(v.telefon && kanda.has(siffror(v.telefon)))).map((v) => ({
          namn: v.namn || v.email, email: v.email, telefon: v.telefon, bransch: v.bransch, ort: v.ort, status: 'ej_ringd',
          anteckning: v.klickad_at ? `Mejlutskicket: klickade på länken ${datum(v.klickad_at)}` : `Mejlutskicket: öppnade mejlet ${datum(v.oppnad_at)}`,
        }));
        if (nya.length) {
          const { error: inFel } = await supabase.from('ringlista').insert(nya);
          if (inFel) return fel(inFel.message, 500);
        }
        await supabase.from('kampanj_mottagare').update({ till_ringlistan_at: new Date().toISOString() }).in('id', ids);
        return NextResponse.json({ ok: true, tillagda: nya.length, fanns: (valda ?? []).length - nya.length });
      }

      case 'avregistrera': {
        if (!body.id) return fel('id krävs');
        const { error } = await supabase.from('kampanj_mottagare')
          .update({ status: 'avregistrerad', avregistrerad_at: new Date().toISOString() }).eq('id', body.id);
        return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
      }

      case 'forsok-igen': {
        // Fel på en adress: tillbaka i kön, först
        if (!body.id) return fel('id krävs');
        const { error } = await supabase.from('kampanj_mottagare').update({ status: 'vantar', fel: null }).eq('id', body.id).eq('status', 'fel');
        return error ? fel(error.message, 500) : NextResponse.json({ ok: true });
      }

      default:
        return fel('Okänd action');
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Internt fel';
    console.error('[admin/kampanj]', msg);
    return fel(msg, 500);
  }
}
