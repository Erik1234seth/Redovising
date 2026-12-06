import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { KampanjFel, lasInstallningar, skickaKampanjmejl, varforInte } from '@/lib/kampanj';

/**
 * Skickar nästa mejl i utskicket, om det är dags. Apps Script
 * (apps-script/kampanj.gs) anropar den varje minut; takten, tidsfönstret och
 * pausen styrs av kampanj_installningar, så att de går att ändra i
 * adminpanelen utan att röra scriptet.
 *
 * Svarar alltid 200 med vad som hände, så att Apps Script-loggen visar det.
 */

const fel = (error: string, status: number) => NextResponse.json({ error }, { status });

/** En trigger som kommer några sekunder tidigt ska inte hoppa över en hel minut. */
const MARGINAL_MS = 20_000;

export async function POST(request: Request) {
  if (request.headers.get('x-inmail-secret') !== process.env.INMAIL_SECRET) return fel('Unauthorized', 401);

  const supabase = createServerClient();
  try {
    const inst = await lasInstallningar(supabase);
    const hinder = varforInte(inst);
    if (hinder) return NextResponse.json({ skickat: false, orsak: hinder });

    // Turen tas i samma uppdatering som den kontrolleras, så att två anrop
    // samtidigt aldrig skickar två mejl
    const nu = new Date();
    const grans = new Date(nu.getTime() - inst.intervall_minuter * 60_000 + MARGINAL_MS).toISOString();
    const { data: tur, error: turFel } = await supabase.from('kampanj_installningar')
      .update({ senast_skickad_at: nu.toISOString() })
      .eq('id', 1).eq('aktiv', true)
      .or(`senast_skickad_at.is.null,senast_skickad_at.lte.${grans}`)
      .select('id');
    if (turFel) return fel(turFel.message, 500);
    if (!tur?.length) return NextResponse.json({ skickat: false, orsak: 'inte dags än' });

    // Några försök ifall någon annan hann ta samma rad
    for (let forsok = 0; forsok < 3; forsok++) {
      const { data: nasta, error } = await supabase.from('kampanj_mottagare')
        .select('id, email, namn, token').eq('status', 'vantar')
        .order('created_at').order('id').limit(1).maybeSingle();
      if (error) return fel(error.message, 500);
      if (!nasta) {
        await supabase.from('kampanj_installningar')
          .update({ aktiv: false, paus_orsak: 'alla i listan har fått mejlet', updated_at: nu.toISOString() }).eq('id', 1);
        return NextResponse.json({ skickat: false, orsak: 'listan är slut' });
      }

      const { data: tagen } = await supabase.from('kampanj_mottagare')
        .update({ status: 'skickar' }).eq('id', nasta.id).eq('status', 'vantar').select('id');
      if (!tagen?.length) continue;

      try {
        const resendId = await skickaKampanjmejl(inst, nasta);
        await supabase.from('kampanj_mottagare')
          .update({ status: 'skickad', skickad_at: new Date().toISOString(), resend_id: resendId, fel: null }).eq('id', nasta.id);
        return NextResponse.json({ skickat: true, till: nasta.email });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (e instanceof KampanjFel && e.adressfel) {
          await supabase.from('kampanj_mottagare').update({ status: 'fel', fel: msg }).eq('id', nasta.id);
          return NextResponse.json({ skickat: false, orsak: `adressen gick inte: ${msg}` });
        }
        // Felet gäller alla mejl: mottagaren står kvar först i kön och utskicket pausas
        await supabase.from('kampanj_mottagare').update({ status: 'vantar', fel: msg }).eq('id', nasta.id);
        await supabase.from('kampanj_installningar')
          .update({ aktiv: false, paus_orsak: `Resend: ${msg}`, updated_at: new Date().toISOString() }).eq('id', 1);
        return NextResponse.json({ skickat: false, orsak: `pausat, Resend: ${msg}` });
      }
    }
    return NextResponse.json({ skickat: false, orsak: 'hittade ingen ledig mottagare' });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Internt fel';
    console.error('[kampanj/skicka-nasta]', msg);
    return fel(msg, 500);
  }
}
