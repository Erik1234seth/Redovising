import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FLYTTAD_FOR_HAND } from '@/lib/underlag/sortering';
import { reservtitel, underlagsnamn } from '@/lib/underlag/namn';
import { BETAL_OCH_MOMS, FORETAGSKONTO, KREDITKORT, PRIVAT_UT, type Omvand } from '@regelverk/konton';
import { kontonamn } from '@regelverk/las';
import { sparaFragor } from '@/lib/kundfragor/skriv';
import { omdomeAv, valjKonto } from '../kontera';
import { bokforForfallna } from '../preliminar';
import { markeraDubbletter } from '@/lib/transaktioner/dubbletter';
import { matchaBetalningar } from '@/lib/betalningar/kor';
import { lasInVerifikationer } from '@/lib/transaktioner/import';
import { MODELL } from './anrop';
import type { Filpost } from './forbered';
import type { Resultat, ResultatFil, ResultatTransaktion } from './svar';

/**
 * Flödets svar skrivs till bokföringen: underlagens transaktioner ersätts med
 * de nya, och varje transaktion får sin kontering. En grön kontering blir
 * verifikation direkt (../preliminar), en gul när byrån godkänt den eller valt
 * konto, en röd bokförs inte. Frågorna till kunden sparas som förslag.
 *
 * En omkörning tar aldrig bort något bokfört: en transaktion som har en
 * verifikation ligger kvar som den är, och bara de andra i filen ersätts
 * (behallBokforda). Ett bokfört köp ändras med Redigera.
 *
 * Ett underlag med verifikationer som inte kommer från en
 * transaktion (inläst SIE, en inläst verifikationslista) rörs inte. Ett redan
 * bokfört underlag får sina verifikationer inlästa efter omgången (lasInBokforda).
 */

const DAGS = () => new Date().toISOString();

/** Står på ett redan bokfört underlag tills dess verifikationer lästs in. */
const LASES_IN = 'Redan bokfört underlag — verifikationerna läses in.';

/**
 * Läser in verifikationerna ur omgångens redan bokförda underlag
 * (verifikationslistor, grundböcker, SIE). Körs efter skrivResultat, när
 * körningen är sparad — en lång lista tar tid, och då ska resten inte vänta.
 * Varje fil får `skrivet` med hur det gick. Svarar med om något lästes.
 */
export async function lasInBokforda(supabase: SupabaseClient, resultat: Resultat): Promise<boolean> {
  const filer = resultat.filer.filter((f) => f.skrivet === LASES_IN);
  for (const f of filer) {
    try {
      f.skrivet = await lasInVerifikationer(supabase, f.underlagId);
    } catch (err) {
      f.skrivet = `Fel: verifikationerna kunde inte läsas in — ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return filer.length > 0;
}

interface UnderlagRad {
  id: string;
  user_id: string | null;
  sender_email: string | null;
  sortering: string | null;
  sortering_orsak: string | null;
}

/**
 * Skriver svaret. Varje fil får `skrivet` — vad som hände med den — och varje
 * transaktion sitt id. `modell` är modellen som svarade; den står på
 * transaktionerna och konteringarna.
 */
export async function skrivResultat(supabase: SupabaseClient, userId: string, filer: Filpost[], resultat: Resultat, modell: string = MODELL): Promise<void> {
  const ids = resultat.filer.map((f) => f.underlagId);
  if (!ids.length) return;
  const perFil = new Map(filer.map((f) => [f.fil.toUpperCase(), f]));

  const [{ data: underlag, error: uFel }, { data: gamla, error: tFel }, { data: verUnderlag, error: vFel }] = await Promise.all([
    supabase.from('bokforing_underlag').select('id, user_id, sender_email, sortering, sortering_orsak').in('id', ids),
    supabase.from('transaktioner').select('id, underlag_id, datum, belopp, valuta, riktning, motpart, beskrivning, fraga_utkast_id, byrans_anteckning').in('underlag_id', ids),
    // Bara verifikationer som inte kommer från en transaktion — Flödes egna ersätts med transaktionerna
    supabase.from('verifikationer').select('underlag_id').in('underlag_id', ids).is('transaktion_id', null),
  ]);
  if (uFel ?? tFel ?? vFel) throw new Error(`Kunde inte läsa underlagen: ${(uFel ?? tFel ?? vFel)!.message}`);
  // Det som redan är bokfört rörs inte. Resten av filens transaktioner ersätts.
  const bokforda = await medVerifikation(supabase, (gamla ?? []).map((t) => t.id as string));
  await behallBokforda(supabase, userId, resultat, (gamla ?? []).filter((t) => bokforda.has(t.id)));
  const ersatts = (gamla ?? []).filter((t) => !bokforda.has(t.id));
  const gamlaIds = ersatts.map((t) => t.id as string);
  const bokfordaUnderlag = new Set((verUnderlag ?? []).map((v) => v.underlag_id as string));
  const rader = new Map(((underlag ?? []) as UnderlagRad[]).map((u) => [u.id, u]));

  // En dubblett kan peka på en transaktion som ersatts — av en annan fil i samma
  // körning, eller en annan del av den. Då står dubbletten som text i stället.
  const refIds = [...new Set(resultat.filer.flatMap((f) => f.transaktioner).map((t) => t.dublett.transaktionId).filter((x): x is string => !!x))];
  const { data: finns } = refIds.length ? await supabase.from('transaktioner').select('id').in('id', refIds) : { data: [] };
  const finnsKvar = new Set((finns ?? []).map((t) => t.id as string));
  for (const t of resultat.filer.flatMap((f) => f.transaktioner)) {
    if (t.dublett.transaktionId && !finnsKvar.has(t.dublett.transaktionId)) t.dublett.transaktionId = null;
  }

  // Kopplingar från andra filer till transaktioner som ersätts nu försvinner med
  // dem. De läses först och pekas om till de nya transaktionerna (pekaOm).
  const inkommande: Koppling[] = [];
  for (let i = 0; i < gamlaIds.length; i += 200) {
    const { data, error } = await supabase.from('underlag_kopplingar')
      .select('user_id, underlag_id, transaktion_id, datum, belopp, motivering').in('transaktion_id', gamlaIds.slice(i, i + 200));
    if (error) throw new Error(`Kunde inte läsa kopplingarna: ${error.message}`);
    inkommande.push(...((data ?? []) as Koppling[]));
  }

  const skrivs = (f: ResultatFil) => {
    const u = rader.get(f.underlagId);
    return !!u && u.user_id === userId && !bokfordaUnderlag.has(f.underlagId) && !f.delAv && (f.sort === 'underlag' || f.sort === 'komplement');
  };
  const kopplingar = planeraKopplingar(resultat, skrivs);
  const skrivna = new Set<string>();

  for (const f of resultat.filer) {
    const u = rader.get(f.underlagId);
    try {
      if (!u) { f.skrivet = 'Underlaget finns inte längre — inget skrevs.'; continue; }
      if (u.user_id !== userId) { f.skrivet = 'Underlaget hör till en annan kund — inget skrevs.'; continue; }
      if (bokfordaUnderlag.has(f.underlagId)) { f.skrivet = 'Filens verifikationer är inlästa (SIE eller verifikationslista) — den rördes inte.'; continue; }
      if (!f.sort) { f.skrivet = 'Inget svar — filen rördes inte. Kör den igen.'; continue; }
      if (f.sort === 'verifikationer') {
        // Lästs i Flöde, så att Kör Flöde inte skickar den igen. Verifikationerna
        // läses in efter omgången (lasInBokforda), när körningen är sparad.
        await supabase.from('bokforing_underlag').update({ flode_at: DAGS() }).eq('id', f.underlagId);
        f.skrivet = LASES_IN;
        continue;
      }
      const deras = ersatts.filter((t) => t.underlag_id === f.underlagId);
      await sparaInstruktioner(supabase, f.underlagId, deras);
      // Filens egna kopplingar görs om från svaret
      const { error: kFel } = await supabase.from('underlag_kopplingar').delete().eq('underlag_id', f.underlagId);
      if (kFel) throw new Error(`Kunde inte ta bort filens gamla kopplingar: ${kFel.message}`);
      await raderaObokforda(supabase, deras.map((t) => t.id));
      // Har kunden redan fått frågor om filen frågas inte samma sak igen
      const fragad = deras.find((t) => t.fraga_utkast_id)?.fraga_utkast_id ?? null;
      f.skrivet = await skrivFil(supabase, u, f, perFil, fragad, kopplingar, modell);
      skrivna.add(f.underlagId);
    } catch (err) {
      f.skrivet = `Fel: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  await namnge(supabase, userId, resultat, perFil, (id) => rader.get(id)?.user_id === userId);
  await kopplaUnderlag(supabase, userId, resultat, kopplingar, skrivna);
  await pekaOm(supabase, resultat, inkommande, ersatts, kopplingar, skrivna);
  await flyttaAnteckningar(supabase, userId, resultat, ersatts, skrivna);
  await sparaKundfragor(supabase, userId, resultat, skrivna);

  // De gröna bokförs direkt
  for (const f of resultat.filer) {
    if (!skrivna.has(f.underlagId)) continue;
    try {
      const { bokforda, fel } = await bokforForfallna(supabase, { userId, underlagId: f.underlagId, nu: true });
      const delar = [bokforda ? `${bokforda} bokförd${bokforda === 1 ? '' : 'a'}.` : '', ...fel.map((x) => `Kunde inte bokföras: ${x}`)].filter(Boolean);
      if (delar.length) f.skrivet = [f.skrivet, ...delar].filter(Boolean).join(' ');
    } catch (err) {
      f.skrivet = `${f.skrivet ?? ''} Kunde inte bokföras: ${err instanceof Error ? err.message : String(err)}`.trim();
    }
  }

  // De nya transaktionerna kan vara köp och fakturor som redan syns i banken.
  // Matcha dem nu, i stället för vid nästa banksynk. Ett fel här stoppar inte
  // körningen — matchningen räknas om från början nästa gång.
  if (skrivna.size) {
    // Betalningsmatchningen först: en bankrad som betalar en faktura kopplas till fakturans transaktion
    await matchaBetalningar(supabase, userId).catch((err) => console.error('[flode] betalningsmatchningen misslyckades:', err));
    await markeraDubbletter(supabase, userId).catch((err) => console.error('[flode] dubblettmatchningen mot banken misslyckades:', err));
    // Kontantmetodens fakturor som banken visar är betalda kan bokföras först nu, på bankens dag (../kontantfaktura)
    for (const f of resultat.filer) {
      if (!skrivna.has(f.underlagId)) continue;
      try {
        const { bokforda } = await bokforForfallna(supabase, { userId, underlagId: f.underlagId, nu: true });
        if (bokforda) f.skrivet = [f.skrivet, `${bokforda} bokförd${bokforda === 1 ? '' : 'a'} på betaldagen från banken.`].filter(Boolean).join(' ');
      } catch (err) {
        console.error('[flode] bokföringen efter betalningsmatchningen misslyckades:', err);
      }
    }
  }
}

/** Transaktionerna som har en verifikation. */
async function medVerifikation(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const ut = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', ids.slice(i, i + 200));
    if (error) throw new Error(`Kunde inte läsa verifikationerna: ${error.message}`);
    for (const v of data ?? []) ut.add(v.transaktion_id as string);
  }
  return ut;
}

/** Verifikationer följer med när en transaktion raderas. Därför prövas det en gång till, precis före. */
async function raderaObokforda(supabase: SupabaseClient, ids: string[]) {
  const bokforda = await medVerifikation(supabase, ids);
  const bort = ids.filter((id) => !bokforda.has(id));
  for (let i = 0; i < bort.length; i += 200) {
    const { error } = await supabase.from('transaktioner').delete().in('id', bort.slice(i, i + 200));
    if (error) throw new Error(`Kunde inte ta bort de gamla transaktionerna: ${error.message}`);
  }
}

interface GammalRad {
  id: string; underlag_id: string; datum: string | null; belopp: number; valuta: string | null; riktning: 'in' | 'ut';
  motpart: string | null; beskrivning: string | null;
}

/**
 * Bokförda transaktioner i filer som körs om: de står kvar i resultatet som de
 * är bokförda, i stället för AI:ns nya läsning av samma affär. Finns det sedan
 * andra nya affärer i filen granskas de, så att inget bokförs två gånger.
 */
async function behallBokforda(supabase: SupabaseClient, userId: string, resultat: Resultat, bokforda: GammalRad[]) {
  if (!bokforda.length) return;
  // Så som de visades i den senaste körningen
  const forut = new Map<string, ResultatTransaktion>();
  const { data, error } = await supabase.from('kontering_prov').select('resultat').eq('user_id', userId).eq('status', 'klar')
    .is('jamfor_med', null).overlaps('underlag_ids', [...new Set(bokforda.map((t) => t.underlag_id))]).order('created_at');
  if (error) throw new Error(`Kunde inte läsa de tidigare körningarna: ${error.message}`);
  for (const r of data ?? []) for (const f of (r.resultat as Resultat | null)?.filer ?? []) for (const t of f.transaktioner) if (t.transaktionId) forut.set(t.transaktionId, t);
  // Och det som faktiskt är bokfört
  const ids = bokforda.map((t) => t.id);
  const [{ data: ver, error: vFel }, { data: konteringar, error: kFel }] = await Promise.all([
    supabase.from('verifikationer').select('transaktion_id, betalning, verifikation_rader(radnr, konto, kontonamn, belopp, borttagen)').in('transaktion_id', ids),
    supabase.from('konteringar').select('transaktion_id, momssats, momsdelar, omvand, motivering').in('transaktion_id', ids),
  ]);
  if (vFel ?? kFel) throw new Error(`Kunde inte läsa det bokförda: ${(vFel ?? kFel)!.message}`);
  const bokfort = (id: string): Pick<ResultatTransaktion, 'kontering' | 'verifikation'> => {
    const rader = ((ver ?? []).find((v) => v.transaktion_id === id && !v.betalning)?.verifikation_rader ?? []) as { radnr: number; konto: string; kontonamn: string | null; belopp: number; borttagen: boolean }[];
    const verifikation = rader.filter((r) => !r.borttagen).sort((a, b) => a.radnr - b.radnr).map((r) => ({ konto: r.konto, kontonamn: r.kontonamn ?? '', belopp: Number(r.belopp) }));
    const huvud = verifikation.find((r) => !BETAL_OCH_MOMS.test(r.konto)) ?? verifikation[0];
    const k = (konteringar ?? []).find((x) => x.transaktion_id === id);
    const bas = forut.get(id)?.kontering ?? { motivering: k?.motivering ?? '', regler: [], momssats: k?.momssats ?? null, momsdelar: k?.momsdelar ?? null, omvand: (k?.omvand ?? null) as Omvand | null };
    return { verifikation, kontering: { ...bas, konto: huvud?.konto ?? null, kontonamn: huvud?.kontonamn ?? '', flaggor: [], omdome: 'gron' } };
  };

  for (const f of resultat.filer) {
    const deras = bokforda.filter((t) => t.underlag_id === f.underlagId);
    // Fick filen inget svar rörs den inte alls
    if (!deras.length || !f.sort) continue;
    const nya = [...f.transaktioner];
    const behallna = deras.map((g): ResultatTransaktion => {
      const samma = (t: ResultatTransaktion) => t.riktning === g.riktning && Math.abs(t.belopp - Math.abs(Number(g.belopp))) <= 1;
      const exakt = nya.findIndex((t) => samma(t) && t.datum === g.datum);
      const i = exakt >= 0 ? exakt : nya.findIndex(samma);
      const [ny] = i >= 0 ? nya.splice(i, 1) : [undefined];
      const visad = forut.get(g.id) ?? {
        nr: 0, datum: g.datum, beskrivning: g.beskrivning ?? '', motpart: g.motpart ?? '', belopp: Math.abs(Number(g.belopp)), moms: 0,
        valuta: g.valuta ?? 'SEK', riktning: g.riktning, vat_nummer: '', anteckning: '', uppgifter: {}, kronor: null, saknas: [], antaganden: '',
        dublett: { status: 'unik' as const, ref: '', motivering: '', transaktionId: null, refText: '' }, fel: null,
      };
      return { ...visad, ...bokfort(g.id), saknas: [], fel: null, nr: ny?.nr ?? 0, transaktionId: g.id, behallen: true };
    });
    for (const t of nya) {
      if (!t.kontering || t.dublett.status === 'dublett') continue;
      t.kontering.flaggor.push({ typ: 'redan-bokford', allvar: 'granskning', text: 'Filen har redan bokförda affärer. Kontrollera att den här inte är en av dem.' });
      t.kontering.omdome = omdomeAv(t.kontering.flaggor);
    }
    let nr = Math.max(0, ...f.transaktioner.map((t) => t.nr));
    for (const t of behallna) t.nr ||= ++nr;
    f.transaktioner = [...behallna, ...nya].sort((a, b) => a.nr - b.nr);
    // En redan bokförd fil är ett underlag, vad den än sorterades som nu
    if (f.sort !== 'komplement') f.sort = 'underlag';
    f.delAv = '';
  }
}

/** Frågorna AI:n skrev, kopplade till transaktionerna som sparades. */
async function sparaKundfragor(supabase: SupabaseClient, userId: string, resultat: Resultat, skrivna: Set<string>) {
  const per = new Map<string, { id: string; underlagId: string }>(resultat.filer.filter((f) => skrivna.has(f.underlagId))
    .flatMap((f) => f.transaktioner.filter((t) => t.transaktionId && !t.behallen).map((t) => [`${f.fil}.${t.nr}`, { id: t.transaktionId!, underlagId: f.underlagId }] as const)));
  const nya = (resultat.kundfragor ?? []).flatMap(({ kop, ...fraga }) => {
    const deras = kop.map((k) => per.get(k.toUpperCase())).filter((x): x is NonNullable<typeof x> => !!x);
    return deras.length ? [{ ...fraga, transaktion_ids: deras.map((x) => x.id), underlag_ids: [...new Set(deras.map((x) => x.underlagId))] }] : [];
  });
  await sparaFragor(supabase, userId, nya).catch((err) => {
    resultat.kontroller.push(`Frågorna till kunden kunde inte sparas: ${err instanceof Error ? err.message : String(err)}`);
  });
}

interface Mal { transaktion_id?: string; verifikation_id?: string; malFil?: string }
interface Koppling { user_id: string; underlag_id: string; transaktion_id: string | null; datum: string | null; belopp: number | null; motivering: string | null }

/**
 * En säker dubblett är samma affär som något som redan finns — kvittot till en
 * kontoutdragsrad, en verifikation i SIE. Den blir ingen egen transaktion; filen
 * kopplas dit som ett extra underlag. Det som pekas ut avgörs här, innan något
 * skrivs, och transaktionerna som ska skrivas får sina id redan nu så att en
 * rad i en annan fil i körningen kan pekas på.
 *
 * Går dubbletten inte att peka ut — en fil i ett annat anrop, en rad som
 * ersatts — sparas den inte heller som en egen transaktion. Raden står kvar i
 * Flöde som "Kunde inte kopplas" (skrivFil).
 */
function planeraKopplingar(resultat: Resultat, skrivs: (f: ResultatFil) => boolean): Map<ResultatTransaktion, Mal> {
  const mal = new Map<ResultatTransaktion, Mal>();
  const filer = resultat.filer.filter(skrivs);
  for (const f of filer) {
    for (const t of f.transaktioner) {
      if (t.dublett.status !== 'dublett' || t.behallen) continue;
      if (t.dublett.transaktionId) mal.set(t, { transaktion_id: t.dublett.transaktionId });
      else if (t.dublett.verifikationId) mal.set(t, { verifikation_id: t.dublett.verifikationId });
    }
  }
  for (const f of filer) for (const t of f.transaktioner) if (!mal.has(t) && !t.behallen) t.transaktionId = randomUUID();

  // En transaktion i en annan fil i samma körning: den rad AI:n pekade ut ("F3.2")
  for (const f of filer) {
    for (const t of f.transaktioner) {
      if (t.dublett.status !== 'dublett' || mal.has(t) || !t.dublett.refUnderlag || t.dublett.refUnderlag === f.underlagId) continue;
      const vald = filer.find((x) => x.underlagId === t.dublett.refUnderlag)?.transaktioner
        .find((x) => x.nr === t.dublett.refNr && !mal.has(x) && x.dublett.status !== 'dublett' && x.transaktionId);
      if (!vald) continue;
      mal.set(t, { transaktion_id: vald.transaktionId, malFil: t.dublett.refUnderlag });
      t.transaktionId = undefined;
    }
  }
  return mal;
}

/** Sparar kopplingarna för filerna som skrevs. */
async function kopplaUnderlag(
  supabase: SupabaseClient, userId: string, resultat: Resultat,
  kopplingar: Map<ResultatTransaktion, Mal>, skrivna: Set<string>,
) {
  for (const f of resultat.filer) {
    if (!skrivna.has(f.underlagId)) continue;
    const rader = new Map<string, Record<string, unknown>>();
    for (const t of f.transaktioner) {
      const m = kopplingar.get(t);
      if (!m) continue;
      // Pekar den på en rad i en fil som inte skrevs finns raden inte
      if (m.malFil && !skrivna.has(m.malFil)) { t.kopplad = `Kunde inte kopplas — ${t.dublett.refText || 'raden'} skrevs inte.`; continue; }
      const nyckel = m.transaktion_id ?? `v${m.verifikation_id}`;
      rader.set(nyckel, {
        user_id: userId, underlag_id: f.underlagId,
        transaktion_id: m.transaktion_id ?? null, verifikation_id: m.verifikation_id ?? null,
        datum: t.datum, belopp: t.belopp, motivering: t.dublett.motivering || null,
      });
      t.kopplad = `Kopplad till ${t.dublett.refText || (m.verifikation_id ? 'en bokförd verifikation' : 'en befintlig transaktion')} som extra underlag.`;
    }
    if (!rader.size) continue;
    const { error } = await supabase.from('underlag_kopplingar').insert([...rader.values()]);
    if (error) { f.skrivet = `${f.skrivet ?? ''} Kopplingarna kunde inte sparas: ${error.message}`.trim(); continue; }

    // En rad på en kreditkortsfaktura som kopplats till ett kvitto: kvittot betalades med kreditkortet
    const kortkop = f.transaktioner
      .filter((t) => t.uppgifter?.kreditkort === true && kopplingar.get(t)?.transaktion_id && t.kopplad?.startsWith('Kopplad'))
      .map((t) => kopplingar.get(t)!.transaktion_id!);
    if (kortkop.length) {
      try {
        const flyttade = await markeraKortkop(supabase, userId, kortkop);
        if (flyttade) f.skrivet = `${f.skrivet ?? ''} ${flyttade} kvitto${flyttade === 1 ? '' : 'n'} bokfört mot ${KREDITKORT} i stället, betalt med kreditkortet.`.trim();
      } catch (err) {
        f.skrivet = `${f.skrivet ?? ''} Kunde inte flytta kvittona till ${KREDITKORT}: ${err instanceof Error ? err.message : String(err)}`.trim();
      }
    }
  }
}

/**
 * Transaktioner som visat sig vara betalda med kreditkort får
 * `uppgifter.kreditkort`. Är de redan bokförda byts betalkontot på
 * verifikationen till kortskulden; resten av den rörs inte. Svarar med hur
 * många som ändrades.
 */
async function markeraKortkop(supabase: SupabaseClient, userId: string, ids: string[]): Promise<number> {
  const { data, error } = await supabase.from('transaktioner').select('id, uppgifter').eq('user_id', userId).in('id', [...new Set(ids)]);
  if (error) throw new Error(error.message);
  const andras = (data ?? []).filter((t) => (t.uppgifter as Record<string, unknown> | null)?.kreditkort !== true);
  for (const t of andras) {
    const { error: uFel } = await supabase.from('transaktioner')
      .update({ uppgifter: { ...((t.uppgifter as Record<string, unknown> | null) ?? {}), kreditkort: true } }).eq('id', t.id);
    if (uFel) throw new Error(uFel.message);
  }
  if (!andras.length) return 0;
  const andrade = andras.map((t) => t.id as string);
  const { data: ver, error: vFel } = await supabase.from('verifikationer').select('id').in('transaktion_id', andrade).eq('user_id', userId).eq('kalla', 'ai');
  if (vFel) throw new Error(vFel.message);
  if (ver?.length) {
    const { error: rFel } = await supabase.from('verifikation_rader').update({ konto: KREDITKORT, kontonamn: kontonamn(KREDITKORT) })
      .in('verifikation_id', ver.map((v) => v.id)).in('konto', [FORETAGSKONTO, PRIVAT_UT]).eq('borttagen', false);
    if (rFel) throw new Error(rFel.message);
  }
  const { fel } = await bokforForfallna(supabase, { userId, transaktionIds: andrade, nu: true });
  if (fel.length) throw new Error(fel.join(' · '));
  return andrade.length;
}

/**
 * Kopplingar från andra filer till en transaktion som ersattes pekas om till
 * den nya transaktionen ur samma fil med samma belopp och riktning. Filer som
 * själva skrevs om i körningen har redan fått nya kopplingar.
 */
async function pekaOm(
  supabase: SupabaseClient, resultat: Resultat, inkommande: Koppling[],
  gamla: { id: string; underlag_id: string; datum: string | null; belopp: number; riktning?: string | null }[],
  kopplingar: Map<ResultatTransaktion, Mal>, skrivna: Set<string>,
) {
  const rader: Record<string, unknown>[] = [];
  for (const k of inkommande) {
    if (skrivna.has(k.underlag_id)) continue;
    const g = gamla.find((x) => x.id === k.transaktion_id);
    if (!g || !skrivna.has(g.underlag_id)) continue;
    const nya = (resultat.filer.find((f) => f.underlagId === g.underlag_id)?.transaktioner ?? [])
      .filter((t) => t.transaktionId && !kopplingar.has(t) && Math.abs(t.belopp - Number(g.belopp)) < 1 && t.riktning === g.riktning);
    const ny = nya.find((t) => t.datum === g.datum) ?? nya[0];
    if (!ny) continue;
    rader.push({ ...k, transaktion_id: ny.transaktionId });
  }
  if (rader.length) {
    const { error } = await supabase.from('underlag_kopplingar').insert(rader);
    if (error) console.error('[flode] kunde inte peka om kopplingarna:', error.message);
  }
}

/**
 * Byråns kontext på en enskild transaktion skulle försvinna med den. Den
 * flyttas till filen, med vilken transaktion den gällde, så att den följer med
 * nästa gång filen körs.
 */
async function sparaInstruktioner(
  supabase: SupabaseClient,
  underlagId: string,
  gamla: { id: string; datum: string | null; belopp: number; valuta: string | null; motpart: string | null; beskrivning: string | null }[],
) {
  if (!gamla.length) return;
  const { data } = await supabase.from('flodes_instruktioner').select('id, transaktion_id, text').eq('omfang', 'transaktion').in('transaktion_id', gamla.map((t) => t.id));
  for (const i of data ?? []) {
    const t = gamla.find((x) => x.id === i.transaktion_id);
    const vilken = t ? `${t.datum ?? 'okänt datum'} ${Number(t.belopp)} ${t.valuta || 'SEK'} ${t.motpart || t.beskrivning || ''}`.trim() : 'en transaktion i filen';
    await supabase.from('flodes_instruktioner').update({
      omfang: 'underlag', underlag_id: underlagId, transaktion_id: null, text: `Gäller transaktionen ${vilken}: ${i.text}`,
    }).eq('id', i.id);
  }
}

/**
 * Byråns egna anteckningar (transaktioner.byrans_anteckning) följer med när en
 * fil körs om: till den nya transaktionen för samma affär — samma riktning och
 * nästan samma belopp, som `sammaGamla` i Flöde — annars till filens första.
 * Blev filen inga transaktioner alls finns ingenstans att lägga dem.
 */
async function flyttaAnteckningar(
  supabase: SupabaseClient,
  userId: string,
  resultat: Resultat,
  gamla: { id: string; underlag_id: string; belopp: number; riktning: string; byrans_anteckning: string | null }[],
  skrivna: Set<string>,
) {
  const nya = new Map<string, string[]>();
  for (const f of resultat.filer) {
    if (!skrivna.has(f.underlagId)) continue;
    const mal = f.transaktioner.filter((t) => t.transaktionId);
    for (const g of gamla.filter((x) => x.underlag_id === f.underlagId && x.byrans_anteckning?.trim())) {
      const t = mal.find((x) => x.riktning === g.riktning && Math.abs(x.belopp - Math.abs(Number(g.belopp))) <= 1) ?? mal[0];
      if (!t) {
        console.error(`[skriv] Anteckningen på ${g.id} fick ingen ny transaktion i ${f.namn}`);
        continue;
      }
      nya.set(t.transaktionId!, [...(nya.get(t.transaktionId!) ?? []), g.byrans_anteckning!.trim()]);
    }
  }
  for (const [id, texter] of nya) {
    // En kopplad rad pekar på en transaktion som kan ha en egen anteckning sedan förut
    const { data } = await supabase.from('transaktioner').select('byrans_anteckning').eq('id', id).eq('user_id', userId).maybeSingle();
    const alla = [...new Set([data?.byrans_anteckning?.trim(), ...texter].filter((x): x is string => !!x))];
    const { error } = await supabase.from('transaktioner').update({ byrans_anteckning: alla.join('\n\n') }).eq('id', id).eq('user_id', userId);
    if (error) console.error(`[skriv] Kunde inte flytta anteckningen till ${id}:`, error.message);
  }
}

/**
 * Ger filerna sina beskrivande namn (@/lib/underlag/namn): modellens titel
 * med transaktionernas datum först. En sida av ett dokument i en annan fil får
 * dokumentets namn. Ett fel här stoppar inte körningen — namnet är bara för
 * byråns lista.
 */
async function namnge(supabase: SupabaseClient, userId: string, resultat: Resultat, perFil: Map<string, Filpost>, egen: (id: string) => boolean) {
  const namn = new Map<string, string>();
  for (const f of resultat.filer) {
    if (f.delAv || !egen(f.underlagId)) continue;
    const n = underlagsnamn(f.titel || reservtitel(f.transaktioner, f.vad), f.transaktioner.map((t) => t.datum));
    if (n) namn.set(f.underlagId, n);
  }
  for (const f of resultat.filer) {
    if (!f.delAv || !egen(f.underlagId)) continue;
    const huvud = namn.get(perFil.get(f.delAv)?.underlagId ?? '');
    if (huvud) namn.set(f.underlagId, `${huvud} (forts.)`);
  }
  for (const [id, n] of namn) {
    const { error } = await supabase.from('bokforing_underlag').update({ namn: n }).eq('id', id).eq('user_id', userId);
    if (error) console.error(`[skriv] Kunde inte namnge ${id}:`, error.message);
  }
}

async function skrivFil(
  supabase: SupabaseClient,
  u: UnderlagRad,
  f: ResultatFil,
  perFil: Map<string, Filpost>,
  fragad: string | null,
  kopplingar: Map<ResultatTransaktion, Mal>,
  modell: string,
): Promise<string> {
  const nu = DAGS();
  const handsorterad = u.sortering_orsak === FLYTTAD_FOR_HAND && u.sortering === 'underlag';
  const tom = { transaktioner_utlasta_at: nu, transaktioner_antal: 0, transaktioner_fel: null, varningar: null, flode_at: nu };

  // En sida läses med dokumentets första sida
  if (f.delAv) {
    const huvud = perFil.get(f.delAv);
    if (!huvud) return 'Sidan pekar på en fil som inte fanns i körningen — inget skrevs.';
    await uppdatera(supabase, u.id, { ...tom, del_av: huvud.underlagId, ai_beskrivning: `Sida i ${huvud.namn}` });
    return `Sida i ${huvud.namn}.`;
  }

  // Bara det som inte har med bokföringen att göra går till övriga filer. Ett
  // komplement (kontoutdrag, skattekontoutdrag, rapporter) stannar bland underlagen.
  if (f.sort !== 'underlag' && f.sort !== 'komplement') {
    const vad = f.vad || 'Inget underlag för bokföringen';
    if (handsorterad) {
      await uppdatera(supabase, u.id, { ...tom, del_av: null, ai_beskrivning: vad, transaktioner_fel: `AI:n hittade inga transaktioner — den tror att filen är ${vad}` });
      return `Ligger bland underlagen för hand, men AI:n tror att det är ${vad.toLowerCase()} — inga transaktioner.`;
    }
    await uppdatera(supabase, u.id, { ...tom, del_av: null, sortering: 'ovrigt', sortering_orsak: vad, sortering_at: nu, ai_beskrivning: vad });
    return `Sorterad till övriga filer (${vad}).`;
  }

  const email = u.sender_email?.trim().toLowerCase() || null;
  // Det som är samma affär som något som redan finns kopplas dit efteråt (kopplaUnderlag)
  const kopplade = f.transaktioner.filter((t) => kopplingar.has(t)).length;
  // En dubblett blir aldrig en egen transaktion. Gick den inte att koppla står den kvar i Flöde så att byrån ser den.
  const okopplade = f.transaktioner.filter((t) => !kopplingar.has(t) && !t.behallen && t.dublett.status === 'dublett');
  const behallna = f.transaktioner.filter((t) => t.behallen).length;
  for (const t of okopplade) {
    t.transaktionId = undefined;
    t.kopplad = `Kunde inte kopplas — hittade ingen rad i ${t.dublett.refText || 'det den är dubblett av'} att koppla till.`;
  }
  const nya = f.transaktioner.filter((t) => !kopplingar.has(t) && !t.behallen && t.dublett.status !== 'dublett').map((t) => ({ t, id: t.transaktionId ?? randomUUID() }));
  const rows = nya.map(({ t, id }) => transaktionsrad(t, id, u, email, fragad, nu, modell));
  if (rows.length) {
    const { error } = await supabase.from('transaktioner').insert(rows);
    if (error) throw new Error(`Kunde inte spara transaktionerna: ${error.message}`);
  }
  const konteringar = nya.filter(({ t }) => t.kontering).map(({ t, id }) => ({
    transaktion_id: id,
    user_id: u.user_id,
    modell,
    konto: t.kontering!.konto,
    motkonto: t.kontering!.motkonto ?? null,
    momssats: t.kontering!.momssats,
    momsdelar: t.kontering!.momsdelar,
    omvand: t.kontering!.omvand,
    motivering: t.kontering!.motivering,
    regler: t.kontering!.regler,
    granskning: { status: t.kontering!.status, svarade: modell, flode: true },
    flaggor: t.kontering!.flaggor,
    omdome: t.kontering!.omdome,
    created_at: nu,
  }));
  if (konteringar.length) {
    const { error } = await supabase.from('konteringar').insert(konteringar);
    if (error) {
      await raderaObokforda(supabase, rows.map((r) => r.id));
      throw new Error(`Kunde inte spara konteringarna: ${error.message}`);
    }
  }
  for (const { t, id } of nya) t.transaktionId = id;

  await uppdatera(supabase, u.id, {
    ...tom,
    ...(handsorterad ? {} : { sortering: 'underlag', sortering_orsak: f.sort === 'komplement' ? 'Komplement (Flöde)' : 'Läst av Flöde', sortering_at: nu }),
    del_av: null,
    transaktioner_antal: rows.length + behallna,
    ai_beskrivning: f.vad || null,
    // Ett komplement behöver inte ha egna transaktioner
    transaktioner_fel: rows.length || behallna || kopplade || okopplade.length || f.sort === 'komplement' ? null : 'AI:n hittade inga transaktioner i filen',
  });
  const delar = [
    behallna ? `${behallna} redan bokförd${behallna === 1 ? '' : 'a'} — verifikationerna ligger kvar (ändra med Redigera)` : '',
    rows.length ? `${rows.length} ${rows.length === 1 ? 'transaktion sparad' : 'transaktioner sparade'}` : '',
    kopplade ? `${kopplade} kopplad${kopplade === 1 ? '' : 'e'} till det som redan fanns` : '',
    okopplade.length ? `${okopplade.length} ${okopplade.length === 1 ? 'dubblett kunde' : 'dubbletter kunde'} inte kopplas` : '',
  ].filter(Boolean);
  return delar.length ? `${delar.join(', ')}.` : f.sort === 'komplement' ? 'Komplement utan egna transaktioner.' : 'Inga transaktioner i filen.';
}

function transaktionsrad(t: ResultatTransaktion, id: string, u: UnderlagRad, email: string | null, fragad: string | null, nu: string, modell: string) {
  const d = t.dublett;
  // En dubblett bokförs inte, och då ska kunden inte heller få frågor om den
  const saknas = d.status === 'dublett' ? [] : t.saknas;
  return {
    id,
    user_id: u.user_id,
    customer_email: email,
    underlag_id: u.id,
    radnr: t.nr,
    datum: t.datum,
    beskrivning: t.beskrivning || null,
    motpart: t.motpart || null,
    belopp: t.belopp,
    moms: t.moms || null,
    valuta: t.valuta || 'SEK',
    riktning: t.riktning,
    anteckning: t.anteckning || null,
    vat_nummer: t.vat_nummer || null,
    uppgifter: t.uppgifter,
    kronor: t.kronor,
    kalla: 'ai',
    modell,
    dublettkoll: { status: d.status, av: d.transaktionId, avFil: d.status === 'unik' ? null : d.refText || null, motivering: d.motivering, modell },
    // En dubblett av en transaktion pekar på den. En dubblett av en hel fil har ingen rad att peka på.
    dublett_av: d.status === 'dublett' ? d.transaktionId : null,
    // Orsaken står alltid: pekar dublett_av på en rad som senare ersätts blir den null, och då ska raden ändå inte bokföras
    dublett_orsak: d.status === 'dublett' ? `Dubblett av ${d.refText || 'ett annat underlag'}` : null,
    // Det som saknas följer med när kunden svarat (../kundsvar)
    tillrackligt: { status: saknas.length ? 'saknar' : 'tillrackligt', saknas, antaganden: t.antaganden, modell },
    fraga_utkast_id: saknas.length ? fragad : null,
    konterad_at: t.kontering ? nu : null,
  };
}

async function uppdatera(supabase: SupabaseClient, id: string, falt: Record<string, unknown>) {
  const { error } = await supabase.from('bokforing_underlag').update(falt).eq('id', id);
  if (error) throw new Error(`Kunde inte uppdatera underlaget: ${error.message}`);
}

/**
 * Byrån godkänner en gul kontering som den är — samma sak som att välja
 * kontot i Kontering. Den blir verifikation direkt. Ångra tar bort
 * verifikationen och valet, och då väntar transaktionen på granskning igen.
 */
export async function godkannTransaktion(supabase: SupabaseClient, userId: string, t: ResultatTransaktion, godkand: boolean): Promise<void> {
  if (!t.transaktionId) throw new Error('Transaktionen sparades inte i bokföringen — se filens rad');
  if (!godkand) {
    const { error: vFel } = await supabase.from('verifikationer').delete().eq('transaktion_id', t.transaktionId).eq('user_id', userId).eq('kalla', 'ai');
    if (vFel) throw new Error(`Kunde inte ta bort verifikationen: ${vFel.message}`);
    const { error } = await supabase.from('transaktioner').update({ byrans_kontering: null, konterad_at: DAGS() }).eq('id', t.transaktionId).eq('user_id', userId);
    if (error) throw new Error(`Kunde inte ångra: ${error.message}`);
    return;
  }
  const k = t.kontering;
  if (!k?.konto) throw new Error('Konteringen har inget konto');
  await valjKonto(supabase, userId, t.transaktionId, k.konto, Number(k.momssats) || 0, k.motkonto ?? undefined, k.momsdelar, k.omvand);
}
