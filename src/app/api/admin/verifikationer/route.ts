import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { laddaRegelverk, slaUppKonto } from '@regelverk/las';
import { obetaldaFakturor } from '@/lib/kontering/kontantfaktura';
import { banktransaktioner } from '@/lib/betalningar/bankrader';

/**
 * Raderar verifikationer som markerats i verifikationslistan.
 *
 * DELETE { ids } → { raderade }
 *
 * Konteringsraderna försvinner med verifikationen (on delete cascade). En
 * verifikation som AI:n eller Erik bokfört från en transaktion lämnar
 * transaktionen och konteringsförslagen kvar — den blir obokförd igen och
 * kan bokföras om. Det går inte att ångra en radering.
 */

const CHUNK = 200;

export async function DELETE(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const ids: unknown = body.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((x) => typeof x === 'string' && x)) {
    return NextResponse.json({ error: 'Markera minst en verifikation' }, { status: 400 });
  }
  const supabase = createServerClient();
  let raderade = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await supabase.from('verifikationer').delete().in('id', ids.slice(i, i + CHUNK)).select('id');
    if (error) {
      return NextResponse.json({ error: `Kunde inte radera verifikationerna: ${error.message}`, raderade }, { status: 500 });
    }
    raderade += data?.length ?? 0;
  }
  return NextResponse.json({ raderade });
}

/**
 * Kundens alla verifikationer, för Flödes flik Preliminära verifikationer:
 * Flödes egna, SIE-filernas och allt annat som bokförts, nyast först.
 *
 * GET ?userId= → { verifikationer, vantarBetalning, banktransaktioner }
 *
 * banktransaktioner: transaktionens id → bankraderna som är kopplade till den.
 * Null när kunden inte har någon bank, eller när de inte gick att läsa.
 */
export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId');
  if (!userId) return NextResponse.json({ error: 'userId krävs' }, { status: 400 });
  const supabase = createServerClient();
  const ut: unknown[] = [];
  for (let fran = 0; ; fran += 500) {
    const { data, error } = await supabase.from('verifikationer')
      .select('id, kalla, underlag_id, transaktion_id, betalning, serie, nummer, datum, text, summa, balanserad, bokforing_underlag(file_name, namn), transaktioner(uppgifter), verifikation_rader(radnr, konto, kontonamn, belopp, text, borttagen, tillagd)')
      .eq('user_id', userId)
      .order('datum', { ascending: false, nullsFirst: false })
      .order('id')
      .range(fran, fran + 499);
    if (error) return NextResponse.json({ error: `Kunde inte läsa verifikationerna: ${error.message}` }, { status: 500 });
    for (const v of data ?? []) {
      const fil = v.bokforing_underlag as unknown as { file_name: string; namn: string | null } | null;
      const rader = (v.verifikation_rader ?? []) as { radnr: number; konto: string; kontonamn: string | null; belopp: number | string; text: string | null; borttagen: boolean; tillagd: boolean }[];
      ut.push({
        id: v.id, kalla: v.kalla, underlagId: v.underlag_id, transaktionId: v.transaktion_id, betalning: !!v.betalning,
        serie: v.serie ?? '', nummer: v.nummer ?? '', datum: v.datum ?? '', text: v.text ?? '',
        summa: Number(v.summa), balanserad: v.balanserad,
        // Betaldagen kan ha kommit efter att AI:n läste underlaget, från kundens svar
        betaldatum: (v.transaktioner as unknown as { uppgifter: { betaldatum?: string | null } | null } | null)?.uppgifter?.betaldatum ?? null,
        filnamn: fil ? (fil.namn?.trim() || fil.file_name) : null,
        // Rader som strukits eller lagts till i efterhand (SIE #RTRANS/#BTRANS) räknas inte
        rader: rader.filter((r) => !r.borttagen && !r.tillagd).sort((a, b) => a.radnr - b.radnr)
          .map((r) => ({ konto: r.konto, kontonamn: r.kontonamn ?? '', belopp: Number(r.belopp), text: r.text ?? '' })),
      });
    }
    if ((data ?? []).length < 500) break;
  }
  // Kontantmetodens fakturor som väntar på betalningen, för listan "Väntar på betalning"
  const [vantar, bank] = await Promise.all([
    obetaldaFakturor(supabase, userId).catch((err) => {
      console.error('[verifikationer] kunde inte läsa obetalda fakturor:', err);
      return [];
    }),
    banktransaktioner(supabase, userId).catch((err) => {
      console.error('[verifikationer] kunde inte läsa bankkopplingarna:', err);
      return null;
    }),
  ]);
  // Frågan i appen (@/lib/kundfragor); t.fragad gäller de gamla frågemejlen
  const { data: fragor } = vantar.length
    ? await supabase.from('kundfragor').select('transaktion_ids').eq('user_id', userId).eq('kalla', 'betalning').in('status', ['skickad', 'besvarad']).limit(1000)
    : { data: [] };
  const fragade = new Set((fragor ?? []).flatMap((f) => f.transaktion_ids as string[]));
  return NextResponse.json({
    verifikationer: ut,
    vantarBetalning: vantar.map((t) => ({ transaktionId: t.id, forfallodatum: t.kf.forfallodatum, fragad: t.fragad || fragade.has(t.id) })),
    banktransaktioner: bank,
  });
}

/**
 * Ändrar en verifikation: datum, text och konteringsraderna, som måste gå jämnt
 * ut. Raderna byts ut i sin helhet. Gäller alla verifikationer, också SIE-filens.
 *
 * Är verifikationen Flödes egen står ändringen i transaktionens logg. Körs
 * filen om i Flöde ersätts verifikationen med det Flöde kommer fram till.
 *
 * PATCH { id, datum, text, rader: [{ konto, belopp, text? }] } → { ok }
 */
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  const datum = String(body.datum ?? '').trim();
  const text = String(body.text ?? '').trim();
  const inRader: unknown[] = Array.isArray(body.rader) ? body.rader : [];
  if (!id) return NextResponse.json({ error: 'id krävs' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return NextResponse.json({ error: 'Datumet ska skrivas ÅÅÅÅ-MM-DD' }, { status: 400 });

  const supabase = createServerClient();
  const { data: ver, error: vFel } = await supabase.from('verifikationer')
    .select('id, transaktion_id, datum, text, verifikation_rader(konto, kontonamn, belopp, borttagen, tillagd)').eq('id', id).maybeSingle();
  if (vFel) return NextResponse.json({ error: `Kunde inte läsa verifikationen: ${vFel.message}` }, { status: 500 });
  if (!ver) return NextResponse.json({ error: 'Verifikationen finns inte längre — ladda om sidan' }, { status: 404 });

  // Kontonamnet: kontoplanens, annars det kontot hade på verifikationen förut
  const gamlaRader = (ver.verifikation_rader ?? []) as { konto: string; kontonamn: string | null }[];
  await laddaRegelverk(supabase);
  const lasta = lasRader(inRader, new Map(gamlaRader.map((r) => [r.konto, r.kontonamn ?? ''])));
  if ('fel' in lasta) return NextResponse.json({ error: lasta.fel }, { status: 400 });
  const { rader } = lasta;

  const { error: dFel } = await supabase.from('verifikation_rader').delete().eq('verifikation_id', id);
  if (dFel) return NextResponse.json({ error: `Kunde inte byta raderna: ${dFel.message}` }, { status: 500 });
  const { error: iFel } = await supabase.from('verifikation_rader').insert(rader.map((r, i) => ({
    verifikation_id: id, radnr: i + 1, konto: r.konto, kontonamn: r.kontonamn, belopp: r.belopp, text: r.text,
    objekt: [], borttagen: false, tillagd: false,
  })));
  if (iFel) return NextResponse.json({ error: `Kunde inte spara raderna: ${iFel.message}` }, { status: 500 });

  const summa = Math.round(rader.filter((r) => r.belopp > 0).reduce((s, r) => s + r.belopp, 0) * 100) / 100;
  const { error: uFel } = await supabase.from('verifikationer').update({ datum, text: text || null, summa, balanserad: true }).eq('id', id);
  if (uFel) return NextResponse.json({ error: `Kunde inte spara verifikationen: ${uFel.message}` }, { status: 500 });

  // Flödes egen: ändringen syns i transaktionens logg
  if (ver.transaktion_id) {
    const { data: tx } = await supabase.from('transaktioner').select('anteckning').eq('id', ver.transaktion_id).maybeSingle();
    if (tx) {
      const nu = new Date().toISOString().slice(0, 10);
      const konton = rader.map((r) => `${r.konto} ${r.belopp > 0 ? 'D' : 'K'} ${Math.abs(r.belopp)}`).join(', ');
      await supabase.from('transaktioner').update({ anteckning: [tx.anteckning, `${nu}: Verifikationen ändrad av byrån i Flöde (${konton})`].filter(Boolean).join('\n') }).eq('id', ver.transaktion_id);
    }
  }
  return NextResponse.json({ ok: true });
}

type Rad = { konto: string; kontonamn: string; belopp: number; text: string | null };

/** Konteringsraderna ur anropet, kontrollerade: riktiga konton, belopp på varje rad, jämnt ut. */
function lasRader(inRader: unknown[], tidigareNamn = new Map<string, string>()): { rader: Rad[] } | { fel: string } {
  const rader: Rad[] = [];
  for (const r of inRader as { konto?: unknown; belopp?: unknown; text?: unknown }[]) {
    const konto = String(r?.konto ?? '').trim();
    const belopp = Math.round(Number(r?.belopp) * 100) / 100;
    if (!konto && !belopp) continue;
    if (!/^\d{4}$/.test(konto)) return { fel: `${konto || 'Ett konto'} är inget kontonummer (fyra siffror)` };
    if (!Number.isFinite(belopp) || belopp === 0) return { fel: `Raden på ${konto} saknar belopp` };
    const namn = slaUppKonto(konto)?.namn ?? tidigareNamn.get(konto);
    if (namn === undefined) return { fel: `${konto} finns inte i kontoplanen` };
    rader.push({ konto, kontonamn: namn, belopp, text: typeof r.text === 'string' && r.text.trim() ? r.text.trim() : null });
  }
  if (rader.length < 2) return { fel: 'En verifikation behöver minst två rader' };
  const diff = Math.round(rader.reduce((s, r) => s + r.belopp, 0) * 100);
  if (diff !== 0) return { fel: `Debet och kredit skiljer ${(Math.abs(diff) / 100).toFixed(2)} kr` };
  return { rader };
}

/**
 * En manuell verifikation som byrån lägger in i Flöde. Serie M, numrerad i
 * ordning per kund.
 *
 * POST { userId, datum, text, rader: [{ konto, belopp }] } → { id }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const userId = typeof body.userId === 'string' ? body.userId : '';
  const datum = String(body.datum ?? '').trim();
  const text = String(body.text ?? '').trim();
  if (!userId) return NextResponse.json({ error: 'userId krävs' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return NextResponse.json({ error: 'Datumet ska skrivas ÅÅÅÅ-MM-DD' }, { status: 400 });
  const supabase = createServerClient();
  await laddaRegelverk(supabase);
  const lasta = lasRader(Array.isArray(body.rader) ? body.rader : []);
  if ('fel' in lasta) return NextResponse.json({ error: lasta.fel }, { status: 400 });
  const { rader } = lasta;

  const [{ data: profil }, { data: manuella }] = await Promise.all([
    supabase.from('profiles').select('email').eq('id', userId).maybeSingle(),
    supabase.from('verifikationer').select('nummer').eq('user_id', userId).eq('kalla', 'manuell').limit(10000),
  ]);
  const nummer = Math.max(0, ...(manuella ?? []).map((v) => Number(v.nummer) || 0)) + 1;
  const idag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date());

  const id = crypto.randomUUID();
  const { error } = await supabase.from('verifikationer').insert({
    id, user_id: userId, customer_email: profil?.email ?? null, kalla: 'manuell', serie: 'M', nummer: String(nummer),
    datum, text: text || null, registrerad: idag, signatur: 'Byrån',
    summa: Math.round(rader.filter((r) => r.belopp > 0).reduce((s, r) => s + r.belopp, 0) * 100) / 100, balanserad: true,
  });
  if (error) return NextResponse.json({ error: `Kunde inte spara verifikationen: ${error.message}` }, { status: 500 });
  const { error: rFel } = await supabase.from('verifikation_rader').insert(rader.map((r, i) => ({
    verifikation_id: id, radnr: i + 1, konto: r.konto, kontonamn: r.kontonamn, belopp: r.belopp, datum, text: r.text,
    objekt: [], borttagen: false, tillagd: false,
  })));
  if (rFel) {
    await supabase.from('verifikationer').delete().eq('id', id);
    return NextResponse.json({ error: `Kunde inte spara raderna: ${rFel.message}` }, { status: 500 });
  }
  return NextResponse.json({ id });
}
