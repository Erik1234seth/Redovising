import type { SupabaseClient } from '@supabase/supabase-js';
import { arFonster } from '@/lib/kontering/omgang/svarstid';
import type { Provrad } from '@/lib/kontering/omgang/prov';
import { arUuid } from './person';
import type { Ctx } from './skriva';

// Ladda bara konteringsmotorn när någon faktiskt ber om en körning.
async function flodesmotor() {
  const { underlagAttKora, medSidor, startaProv } = await import('@/lib/kontering/omgang/prov');
  const { MODELL } = await import('@/lib/kontering/omgang/anrop');
  return { underlagAttKora, medSidor, startaProv, MODELL } as const;
}

export async function startaFlode(
  db: SupabaseClient, ctx: Ctx, indata: Record<string, unknown>, ladda = flodesmotor,
) {
  const { jobb, eventId } = ctx;
  const { user_id: userId, urval, uppdrag, underlag_ids: valda, svarstid = 'direkt' } = indata;
  if (jobb.typ !== 'chatt') throw new Error('Bara adminchatten får starta Flöde.');
  const senaste = jobb.refs.at(-1);
  if (senaste?.typ !== 'text' || typeof uppdrag !== 'string' || !uppdrag.trim() || !senaste.text?.includes(uppdrag.trim())) {
    throw new Error('Startuppdraget måste komma från det senaste chattmeddelandet.');
  }
  if (!arUuid(userId) || userId !== userId.toLowerCase()) throw new Error('Hämta kundens user_id med kund.');
  if (urval !== 'nya' && urval !== 'alla' && urval !== 'valda') throw new Error('Ange nya, alla eller valda.');
  if (svarstid !== 'direkt' && !arFonster(svarstid)) throw new Error('Ogiltig svarstid.');
  let ids: string[] = [];
  if (urval === 'valda') {
    if (!Array.isArray(valda) || !valda.length || !valda.every(arUuid)) throw new Error('Ange giltiga underlag_ids för valda filer.');
    ids = [...new Set(valda)];
  } else if (valda !== undefined && (!Array.isArray(valda) || valda.length)) {
    throw new Error('Använd valda när du anger underlag_ids.');
  }

  // driv.ts registrerar varje anrop före körning. Släpp bara fram det första när
  // två chattar försöker starta samma kund innan Flöde hunnit spara första delen.
  const { data: forst, error: loggFel } = await db.from('agent_verktygsanrop').select('event_id')
    .eq('namn', 'starta_flode').eq('indata->>user_id', userId).is('klar_at', null)
    .gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString())
    .order('created_at').order('event_id').limit(1).maybeSingle();
  if (loggFel) throw new Error(loggFel.message);
  if (forst?.event_id !== eventId) throw new Error('En annan start av Flöde pågår för kunden. Ingen ny körning startades.');

  const { data: kund, error: kundFel } = await db.from('profiles').select('full_name, company_name, email').eq('id', userId).maybeSingle();
  if (kundFel) throw new Error(kundFel.message);
  if (!kund) throw new Error('Kundkontot finns inte.');
  const namn = kund.full_name || kund.company_name || kund.email;
  const motor = await ladda();
  const mojliga = await motor.underlagAttKora(db, userId, urval !== 'nya');
  if (urval === 'valda') {
    const tillatna = new Set(mojliga);
    if (ids.some(id => !tillatna.has(id))) {
      throw new Error('Minst ett valt underlag saknas, tillhör en annan kund eller går inte att köra. Inget startades.');
    }
  } else {
    ids = mojliga;
  }
  if (!ids.length) return { kund: namn, status: 'inget_att_kora', urval };

  const { data: aktiva, error } = await db.from('kontering_prov').select('underlag_ids')
    .eq('user_id', userId).is('jamfor_med', null).in('status', ['forbereder', 'skickad', 'tar-emot']);
  if (error) throw new Error(error.message);
  if (aktiva.length) {
    const upptagna = new Set(aktiva.flatMap(r => r.underlag_ids as string[]));
    const filer = await motor.medSidor(db, userId, ids);
    if (filer.some(id => upptagna.has(id))) {
      return { kund: namn, status: 'redan_igang', besked: 'Urvalet överlappar en pågående körning. Ingen ny körning startades.' };
    }
  }

  const korning = crypto.randomUUID();
  const fonster = svarstid === 'direkt' ? null : svarstid;
  try {
    await motor.startaProv(db, userId, ids, { modell: motor.MODELL, korning, fonster });
  } catch (err) {
    throw new Error(`Starten avbröts. Kontrollera körning ${korning} innan nytt försök. ${err instanceof Error ? err.message : err}`);
  }

  // startaProv returnerar även om alla filer hoppades över eller en del misslyckades.
  const { data, error: lasFel } = await db.from('kontering_prov')
    .select('status, underlag_ids, openai_id, varningar, fel').eq('user_id', userId).eq('korning', korning);
  if (lasFel || !data?.length) return { kund: namn, korning, status: 'okand', besked: 'Kontrollera körningen i Flöde. Starta inte igen.' };
  const delar = data as Pick<Provrad, 'status' | 'underlag_ids' | 'openai_id' | 'varningar' | 'fel'>[];
  const skickade = new Set(delar.filter(d => d.openai_id).flatMap(d => d.underlag_ids));
  const fel = delar.filter(d => d.status === 'fel' || d.status === 'forbereder').map(d => d.fel || 'Start ej bekräftad');
  const varningar = delar.flatMap(d => d.varningar ?? []);
  return {
    kund: namn, korning, urval, svarstid, modell: motor.MODELL,
    status: !skickade.size ? 'inget_skickat' : fel.length ? 'delvis_startad' : 'startad',
    skickade_filer: skickade.size, hoppade_filer: varningar.filter(v => !v.delvis).length,
    varningar: varningar.slice(0, 10), fel,
  };
}
