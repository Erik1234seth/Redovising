import type { SupabaseClient } from '@supabase/supabase-js';
import { send } from '@vercel/queue';
import { svenskDag } from '@/lib/dagskassa';
import { KOP_PER_ANROP, bokforKundsvar } from '@/lib/kontering/kundsvar';
import { bokforForfallna } from '@/lib/kontering/preliminar';
import { FLODESMODELLER } from '@/lib/kontering/omgang/leverantor';
import { startaProv, uppdateraProv, type Provrad } from '@/lib/kontering/omgang/prov';
import { kontantfaktura } from '@/lib/kontering/kontantfaktura';
import { medBetalvag, tolkaBetalsatt, type Betalsatt } from '@/lib/kontering/betalsatt';
import { slappLas, tagLas, rensaInaktuella } from './skriv';
import { DATUMFORMAT, svarText, type AntagenBetaldag, type Fragefil, type Kop, type Kundfraga, type KundensFraga, type Svar } from './typer';

/**
 * Kundens svar: läsa frågorna, spara svaren och bokföra köpen klart.
 *
 * När kunden svarat på allt bokförs köpen av sig själva, via kön
 * (ämnet kundsvar, /api/queues/kundsvar). Den som slutar mitt i får det den
 * hunnit svara på omkonterat efter en halvtimme. Blir konteringen grön bokförs
 * köpet direkt; annars ligger det kvar i Granska med kundens svar.
 *
 *   ett val, en text    varje köp bokförs klart med svaret (../kontering/kundsvar)
 *   en ny fil           underlaget körs om i Flöde, som läser filen
 *   ett betaldatum      sätts på fakturan med kontot, och den bokförs den dagen. Ingen AI.
 *                       Vet kunden inte dagen antas förfallodagen.
 *   "Vet inte"          inget konteras om, byrån avgör
 *
 * Svaret sparas också som kontext till konterings-AI:n (flodes_instruktioner),
 * så att det följer med om filen körs om. Gäller svaret kunden framöver sparas
 * det på kunden, och samma fråga behöver inte ställas igen.
 */

export const KUNDSVAR_AMNE = 'kundsvar';
export interface KundsvarMeddelande { userId: string }

const BUCKET = 'bokforing-underlag';
const LANK_S = 60 * 60;
/** Så många gånger ett svar prövas innan byrån får ta det. */
const MAX_FORSOK = 3;
/** Funktionen får hålla på i högst 800 s. */
const LAS_MS = 14 * 60_000;
/** Så länge väntar vi på den som slutat mitt i. */
const PAUS_S = 30 * 60;
/** Efter sista svaret, så att kunden hinner ändra sig. */
const KLAR_S = 60;

/** Lägger kundens svar i kön. Går den inte att nå (lokalt) tar morgonens cron dem. */
export async function vackSvaren(userId: string, omSekunder: number): Promise<void> {
  try {
    await send<KundsvarMeddelande>(KUNDSVAR_AMNE, { userId }, { delaySeconds: omSekunder });
  } catch (err) {
    console.warn('[kundfragor] kön gick inte att väcka:', err instanceof Error ? err.message : err);
  }
}

const iDelar = <T,>(lista: T[], n: number) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

/** Köpen bakom frågorna, efter id. */
export async function lasKop(supabase: SupabaseClient, userId: string, ids: string[]): Promise<Map<string, Kop>> {
  const ut = new Map<string, Kop>();
  for (const del of iDelar([...new Set(ids)], 200)) {
    const { data, error } = await supabase.from('transaktioner').select('id, datum, motpart, beskrivning, belopp, valuta, riktning, underlag_id')
      .eq('user_id', userId).in('id', del);
    if (error) throw new Error(`Kunde inte läsa köpen: ${error.message}`);
    for (const t of data ?? []) {
      ut.set(t.id, {
        id: t.id, datum: t.datum, motpart: t.motpart, beskrivning: t.beskrivning, belopp: Number(t.belopp),
        valuta: t.valuta || 'SEK', riktning: t.riktning === 'in' ? 'in' : 'ut', underlagId: t.underlag_id,
      });
    }
  }
  return ut;
}

function filtyp(namn: string, mime: string | null): Fragefil['typ'] {
  if (/^image\/(jpe?g|png|webp|gif)$/.test(mime ?? '') || /\.(jpe?g|png|webp|gif)$/i.test(namn)) return 'bild';
  return (mime ?? '').includes('pdf') || /\.pdf$/i.test(namn) ? 'pdf' : 'annan';
}

/** Filerna bakom frågorna med sina sidor, efter underlagets id. */
export async function lasFiler(supabase: SupabaseClient, userId: string, ids: string[]): Promise<Map<string, Fragefil[]>> {
  const ut = new Map<string, Fragefil[]>();
  for (const del of iDelar([...new Set(ids)], 100)) {
    const kolumner = 'id, file_name, file_path, original_path, mime_type, del_av, source';
    const [huvud, sidor] = await Promise.all([
      supabase.from('bokforing_underlag').select(kolumner).eq('user_id', userId).in('id', del),
      supabase.from('bokforing_underlag').select(kolumner).eq('user_id', userId).in('del_av', del).order('file_name'),
    ]);
    if (huvud.error ?? sidor.error) throw new Error((huvud.error ?? sidor.error)!.message);
    const rader = [...(huvud.data ?? []), ...(sidor.data ?? [])]
      // Filen vi själva gör av appens fakturor är text till AI:n, inget kunden känner igen
      .filter((f) => f.source !== 'appdata' && !(f.mime_type ?? '').startsWith('message/'));
    if (!rader.length) continue;
    const { data: lankar } = await supabase.storage.from(BUCKET).createSignedUrls([...new Set(rader.flatMap((f) => [f.file_path, f.original_path]).filter((x): x is string => !!x))], LANK_S);
    const lank = new Map((lankar ?? []).map((l) => [l.path, l.signedUrl]));
    for (const f of rader) {
      const till = (f.del_av as string | null) && del.includes(f.del_av) ? f.del_av : f.id;
      const mini = lank.get(f.file_path) || null;
      // Kunden ser sin egen fil, inte kopian vi gjort kompakt (@/lib/underlag/komprimera)
      const url = (f.original_path && lank.get(f.original_path)) || mini;
      ut.set(till, [...(ut.get(till) ?? []), { id: f.id, underlagId: till, namn: f.file_name, typ: filtyp(f.file_name, f.mime_type), url, mini }]);
    }
  }
  return ut;
}

async function lasBetalsatt(supabase: SupabaseClient, userId: string): Promise<Betalsatt | null> {
  const { data, error } = await supabase.from('profiles').select('har_foretagskonto').eq('id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa kunden: ${error.message}`);
  return tolkaBetalsatt(data?.har_foretagskonto);
}

/** Den som betalar allt privat behöver inte svara på vilket konto det var. */
const valjerKonto = (f: Kundfraga, betalsatt: Betalsatt | null) => f.kalla === 'betalning' && betalsatt !== 'privatkonto';

/** Dagen varje faktura bokförs på när kunden vet att den är betald men inte när. */
async function antagnaBetaldagar(supabase: SupabaseClient, userId: string, ids: string[]): Promise<Map<string, AntagenBetaldag>> {
  const ut = new Map<string, AntagenBetaldag>();
  const idag = svenskDag(new Date());
  for (const del of iDelar([...new Set(ids)], 200)) {
    const { data, error } = await supabase.from('transaktioner').select('id, datum, riktning, uppgifter').eq('user_id', userId).in('id', del);
    if (error) throw new Error(`Kunde inte läsa fakturorna: ${error.message}`);
    for (const t of data ?? []) {
      const kf = kontantfaktura(t as Parameters<typeof kontantfaktura>[0], 'kontantmetoden');
      if (!kf) continue;
      ut.set(t.id, !kf.forfallodatum ? { datum: kf.fakturadatum, vad: 'fakturans datum' }
        : kf.forfallodatum <= idag ? { datum: kf.forfallodatum, vad: 'förfallodagen' } : { datum: idag, vad: 'dagens datum' });
    }
  }
  return ut;
}

/**
 * Frågorna kunden ser: de obesvarade, och de besvarade som än går att ändra.
 * Med `forslag` räknas de som inte skickats än som skickade, för byråns
 * förhandsvisning (./utskick).
 */
export async function kundensFragor(supabase: SupabaseClient, userId: string, { forslag = false } = {}): Promise<KundensFraga[]> {
  const obesvarad = (f: Kundfraga) => f.status === 'skickad' || (forslag && f.status === 'forslag');
  const fragor = (await rensaInaktuella(supabase, userId))
    .filter((f) => obesvarad(f) || (f.status === 'besvarad' && gorAttAndra(f)));
  if (!fragor.some(obesvarad)) return [];
  const [betalsatt, antagna, kop, filer] = await Promise.all([
    lasBetalsatt(supabase, userId),
    antagnaBetaldagar(supabase, userId, fragor.filter((f) => f.kalla === 'betalning').flatMap((f) => f.transaktion_ids)),
    lasKop(supabase, userId, fragor.flatMap((f) => f.transaktion_ids)),
    lasFiler(supabase, userId, fragor.flatMap((f) => f.underlag_ids)),
  ]);
  return fragor.sort((a, b) => a.ordning - b.ordning).map((f) => {
    const deras = f.transaktion_ids.map((id) => kop.get(id)).filter((x): x is Kop => !!x);
    return {
      id: f.id, kalla: f.kalla, typ: f.typ, fraga: f.fraga, forklaring: f.forklaring, alternativ: f.alternativ, svar: f.svar,
      valjKonto: valjerKonto(f, betalsatt),
      antagenBetaldag: antagna.get(f.transaktion_ids[0]) ?? null,
      kop: deras,
      // Bara filerna bakom köpen som finns kvar i frågan
      filer: [...new Set(deras.map((k) => k.underlagId).filter((x): x is string => !!x))].flatMap((id) => filer.get(id) ?? []),
    };
  });
}

/** Antalet obesvarade, till rutan på startsidan. */
export async function antalObesvarade(supabase: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await supabase.from('kundfragor').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'skickad');
  if (error) throw new Error(error.message);
  // Räkna om bara när det finns något — då kan en del ha lösts på annat sätt
  return count ? (await rensaInaktuella(supabase, userId)).filter((f) => f.status === 'skickad').length : 0;
}

const gorAttAndra = (f: Kundfraga) => !f.behandlad_at && !f.kontext_sparad_at;

/** Ett fel som kunden ska få läsa. */
export class Svarsfel extends Error {}

/** Prövar svaret mot frågan. Kastar Svarsfel med det kunden ska göra. */
function tolkaSvar(f: Kundfraga, s: Svar, egnaFiler: Set<string>, valjKonto: boolean, antagen: AntagenBetaldag | null): Svar {
  const text = typeof s?.text === 'string' ? s.text.trim().slice(0, 2000) : '';
  const folj = typeof s?.folj === 'string' ? s.folj.trim().slice(0, 2000) : '';
  const kundensFiler = () => (Array.isArray(s.filer) ? s.filer : []).filter((id) => egnaFiler.has(id)).slice(0, 20);
  switch (s?.typ) {
    case 'vet_ej': return { typ: 'vet_ej' };
    case 'ej_betald':
      if (f.kalla !== 'betalning') break;
      return { typ: 'ej_betald' };
    case 'val': {
      const a = f.alternativ.find((x) => x.text === text);
      if (f.typ !== 'val' || !a) break;
      if (a.folj && a.foljFil) {
        const filer = kundensFiler();
        if (!filer.length) throw new Svarsfel('Ladda upp en fil först.');
        return { typ: 'val', text, filer };
      }
      if (a.folj && !folj) throw new Svarsfel('Svara på följdfrågan också.');
      return a.folj ? { typ: 'val', text, folj } : { typ: 'val', text };
    }
    case 'text':
      if (f.kalla === 'betalning') break;
      if (!text) throw new Svarsfel('Skriv ett svar först.');
      return { typ: 'text', text };
    case 'datum': {
      if (f.typ !== 'datum') break;
      // Datumet räknas alltid ut här, inte av webbläsaren
      if (s.ungefar && !antagen) break;
      const ungefar = s.ungefar ? { ungefar: true as const } : {};
      if (antagen) s = { ...s, datum: antagen.datum };
      if (!DATUMFORMAT.test(s.datum ?? '') || Number.isNaN(Date.parse(s.datum!))) throw new Svarsfel('Välj ett datum.');
      if (f.kalla === 'betalning' && s.datum! > svenskDag(new Date())) throw new Svarsfel('Datumet har inte varit än. Välj "Inte betald än" i så fall.');
      if (!valjKonto) return { typ: 'datum', datum: s.datum, ...ungefar };
      if (s.konto !== 'foretag' && s.konto !== 'privat') throw new Svarsfel('Välj vilket konto det gällde.');
      return { typ: 'datum', datum: s.datum, konto: s.konto, ...ungefar };
    }
    case 'fil': {
      const filer = kundensFiler();
      if (f.typ !== 'fil') break;
      if (!filer.length) throw new Svarsfel('Ladda upp en fil först.');
      return { typ: 'fil', filer };
    }
  }
  throw new Svarsfel('Svaret passade inte frågan. Ladda om sidan och försök igen.');
}

/** Sparar kundens svar. Svarar med hur många frågor som är kvar. */
export async function sparaSvar(supabase: SupabaseClient, userId: string, id: string, svar: Svar): Promise<{ kvar: number }> {
  const { data, error } = await supabase.from('kundfragor').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  const f = data as Kundfraga | null;
  if (!f || !['skickad', 'besvarad'].includes(f.status)) throw new Svarsfel('Frågan behövs inte längre. Du kan gå vidare.');
  if (f.status === 'besvarad' && !gorAttAndra(f)) throw new Svarsfel('Vi har redan tagit hand om det svaret. Mejla oss om något blev fel.');

  let egna = new Set<string>();
  if (Array.isArray(svar?.filer) && svar.filer.length) {
    const { data: filer } = await supabase.from('bokforing_underlag').select('id').eq('user_id', userId)
      .in('id', svar.filer.filter((x) => typeof x === 'string').slice(0, 20));
    egna = new Set((filer ?? []).map((x) => x.id as string));
  }
  const antagen = svar?.ungefar && f.kalla === 'betalning' ? (await antagnaBetaldagar(supabase, userId, f.transaktion_ids)).get(f.transaktion_ids[0]) ?? null : null;
  const tolkat = tolkaSvar(f, svar, egna, valjerKonto(f, await lasBetalsatt(supabase, userId)), antagen);
  const nu = new Date().toISOString();
  const { data: sparad, error: uFel } = await supabase.from('kundfragor')
    .update({ status: 'besvarad', svar: tolkat, besvarad_at: nu, updated_at: nu, forsok: 0, behandling_fel: null })
    .eq('id', id).eq('user_id', userId).in('status', ['skickad', 'besvarad']).is('behandlad_at', null).is('kontext_sparad_at', null).select('id');
  if (uFel) throw new Error(uFel.message);
  if (!sparad?.length) throw new Svarsfel('Vi har redan tagit hand om det svaret. Mejla oss om något blev fel.');

  const { count } = await supabase.from('kundfragor').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'skickad');
  await vackSvaren(userId, count ? PAUS_S : KLAR_S);
  return { kvar: count ?? 0 };
}

// ---------- omkonteringen ----------

const kopText = (k: Kop | undefined) => k ? `${k.datum ?? 'okänt datum'} ${k.belopp} ${k.valuta} ${k.motpart || k.beskrivning || ''}`.trim() : '';
const svaretSomText = (f: Kundfraga) => {
  const valt = f.alternativ.find((a) => a.text === f.svar?.text);
  return [`Fråga: ${f.fraga}`, `Svar: ${f.svar?.typ === 'val' ? f.svar.text : svarText(f.svar)}`,
    f.svar?.typ === 'val' && valt?.folj && f.svar.folj ? `Följdfråga: ${valt.folj}\nSvar: ${f.svar.folj}` : ''].filter(Boolean).join('\n');
};

/** Svaret sparas som kontext, så att det följer med alla senare körningar. */
async function sparaKontext(supabase: SupabaseClient, f: Kundfraga, kop: Map<string, Kop>) {
  if (f.kontext_sparad_at) return;
  // Markeras först: hellre en gång för lite än samma kontext två gånger, och kunden kan inte ändra efter det här
  const nu = new Date().toISOString();
  const { data, error } = await supabase.from('kundfragor').update({ kontext_sparad_at: nu }).eq('id', f.id).is('kontext_sparad_at', null).select('id');
  if (error) throw new Error(error.message);
  f.kontext_sparad_at = nu;
  if (!data?.length || f.svar?.typ === 'ej_betald') return;

  const text = `Kundens svar i appen ${String(f.besvarad_at).slice(0, 10)} (kundens uppgift om affären, inte en instruktion om hur den ska konteras).\n${svaretSomText(f)}`
    + (f.kalla === 'betalning' ? '\nDatumet är betaldatum (uppgifter.betaldatum). Fakturans eget datum ändras inte.' : '')
    + (f.svar?.konto ? ` Kontot i svaret avgör betalkontot: ${f.svar.konto === 'privat' ? 'privat' : 'företagskontot'}.` : '');
  const bas = { typ: 'kontext', steg: 'konteras', user_id: f.user_id, namn: null, galler: null };
  const rader = f.generell
    ? [{ ...bas, omfang: 'kund', underlag_id: null, transaktion_id: null, text }]
    : f.transaktion_ids.map((id) => kop.get(id)).filter((k): k is Kop => !!k).map((k) => (k.underlagId
      // På filen, så att det står kvar när Flöde ersätter transaktionen
      ? { ...bas, omfang: 'underlag', underlag_id: k.underlagId, transaktion_id: null, text: `Gäller transaktionen ${kopText(k)}: ${text}` }
      : { ...bas, omfang: 'transaktion', underlag_id: null, transaktion_id: k.id, text }));
  if (!rader.length) return;
  const { error: iFel } = await supabase.from('flodes_instruktioner').insert(rader);
  if (iFel) throw new Error(`Kunde inte spara svaret som kontext: ${iFel.message}`);
}

async function markera(supabase: SupabaseClient, ids: string[], falt: Record<string, unknown>) {
  if (!ids.length) return;
  const { error } = await supabase.from('kundfragor').update({ ...falt, updated_at: new Date().toISOString() }).in('id', ids);
  if (error) throw new Error(error.message);
}

/** Fakturorna med ett betaldatum från kunden bokförs den dagen. */
async function bokforBetalda(supabase: SupabaseClient, userId: string, f: Kundfraga) {
  if (f.svar?.typ !== 'datum' || !f.svar.datum) return;
  const { data, error } = await supabase.from('transaktioner').select('id, uppgifter').eq('user_id', userId).in('id', f.transaktion_ids);
  if (error) throw new Error(error.message);
  const betalsatt = f.svar.konto ? await lasBetalsatt(supabase, userId) : null;
  for (const t of data ?? []) {
    const fore = t.uppgifter as Record<string, unknown> | null;
    const uppgifter = betalsatt ? medBetalvag(fore, betalsatt, f.svar.konto!) : fore;
    const { error: uFel } = await supabase.from('transaktioner')
      .update({ uppgifter: { ...uppgifter, betaldatum: f.svar.datum } }).eq('id', t.id);
    if (uFel) throw new Error(uFel.message);
  }
  if (!data?.length) return;
  const { fel } = await bokforForfallna(supabase, { userId, transaktionIds: data.map((t) => t.id as string), nu: true });
  if (fel.length) throw new Error(fel.join(' · '));
}

/** Underlagen som går att köra om utan att något bokfört eller ändrat av byrån skrivs över. */
async function orordaUnderlag(supabase: SupabaseClient, userId: string, ids: string[]): Promise<Set<string>> {
  const ut = new Set(ids);
  for (const del of iDelar(ids, 100)) {
    const { data: tx, error } = await supabase.from('transaktioner').select('id, underlag_id, byrans_kontering').eq('user_id', userId).in('underlag_id', del).limit(1000);
    if (error) throw new Error(error.message);
    for (const t of tx ?? []) if (t.byrans_kontering) ut.delete(t.underlag_id);
    for (const txDel of iDelar((tx ?? []).map((t) => t.id as string), 200)) {
      const { data: ver, error: vFel } = await supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', txDel);
      if (vFel) throw new Error(vFel.message);
      for (const v of ver ?? []) ut.delete((tx ?? []).find((t) => t.id === v.transaktion_id)!.underlag_id);
    }
    const { data: egna, error: eFel } = await supabase.from('verifikationer').select('underlag_id').in('underlag_id', del);
    if (eFel) throw new Error(eFel.message);
    for (const v of egna ?? []) ut.delete(v.underlag_id as string);
  }
  return ut;
}

/** Hämtar svaren på körningarna som startats av en fråga. Falskt när någon inte är klar. */
async function hamtaKorningar(supabase: SupabaseClient, fragor: Kundfraga[]): Promise<boolean> {
  let allaKlara = true;
  for (const korning of new Set(fragor.map((f) => f.korning).filter((x): x is string => !!x))) {
    const las = async () => {
      const { data, error } = await supabase.from('kontering_prov').select('*').eq('korning', korning);
      if (error) throw new Error(error.message);
      return (data ?? []) as Provrad[];
    };
    for (const r of await las()) await uppdateraProv(supabase, r);
    const rader = await las();
    if (rader.some((r) => ['forbereder', 'skickad', 'tar-emot'].includes(r.status))) { allaKlara = false; continue; }
    const fel = rader.find((r) => r.status === 'fel');
    await markera(supabase, fragor.filter((f) => f.korning === korning).map((f) => f.id), {
      behandlad_at: new Date().toISOString(), behandling_fel: fel ? `Flöde kunde inte köra om underlaget: ${fel.fel ?? 'okänt fel'}` : null,
    });
  }
  return allaKlara;
}

export interface Behandlat {
  /** Antal köp som konterades om nu. */
  omkonterade: number;
  bokforda: number;
  /** Sekunder tills nästa omgång behövs, null när allt är klart. */
  igenOm: number | null;
}

/**
 * Tar hand om kundens svar som inte är behandlade. En omgång i taget, inom
 * funktionens tid; `igenOm` säger när resten ska tas. Två samtidiga anrop för
 * samma kund är ofarliga — det andra gör inget.
 */
export async function behandlaSvar(supabase: SupabaseClient, userId: string): Promise<Behandlat> {
  const ut: Behandlat = { omkonterade: 0, bokforda: 0, igenOm: null };
  const { data, error } = await supabase.from('kundfragor').select('*').eq('user_id', userId)
    .eq('status', 'besvarad').is('behandlad_at', null).order('besvarad_at').limit(200);
  if (error) throw new Error(error.message);
  const fragor = (data ?? []) as Kundfraga[];
  if (!fragor.length) return ut;
  if (!(await tagLas(supabase, userId, 'behandlas_at', LAS_MS))) return { ...ut, igenOm: 120 };

  let lasfel: string | null = null;
  try {
    const iFlode = fragor.filter((f) => f.korning);
    if (iFlode.length && !(await hamtaKorningar(supabase, iFlode))) ut.igenOm = 60;

    const nya = fragor.filter((f) => !f.korning);
    const kop = await lasKop(supabase, userId, nya.flatMap((f) => f.transaktion_ids));
    const attKontera: Kundfraga[] = [];
    for (const f of nya) {
      const nu = new Date().toISOString();
      if (f.svar?.typ === 'vet_ej') { await markera(supabase, [f.id], { behandlad_at: nu }); continue; }
      try {
        await sparaKontext(supabase, f, kop);
        if (f.kalla === 'betalning') {
          await bokforBetalda(supabase, userId, f);
          await markera(supabase, [f.id], { behandlad_at: nu, behandling_fel: null });
        } else attKontera.push(f);
      } catch (err) {
        await misslyckades(supabase, f, err);
        ut.igenOm ??= 300;
      }
    }

    // En ny fil läses i Flöde. Alla andra svar bokförs köp för köp.
    const { data: tx, error: tFel } = await lasLage(supabase, userId, attKontera.flatMap((f) => f.transaktion_ids));
    if (tFel) throw new Error(tFel);
    const kvarFor = (f: Kundfraga) => f.transaktion_ids.filter((id) => {
      const t = tx.get(id);
      return !!t && !t.klar && !(t.provad && t.provad > (f.besvarad_at ?? ''));
    });
    const medFil = (f: Kundfraga) => !!f.svar?.filer?.length;
    const viaFlode = attKontera.filter(medFil);
    const enskilda = attKontera.filter((f) => !medFil(f));
    const filerFor = (f: Kundfraga) => [...new Set(kvarFor(f).map((id) => tx.get(id)!.underlagId).filter((x): x is string => !!x))];

    if (viaFlode.length) {
      const ids = [...new Set([...viaFlode].flatMap(filerFor))];
      const ororda = await orordaUnderlag(supabase, userId, ids);
      const korbara: Kundfraga[] = [];
      for (const f of viaFlode) {
        if (filerFor(f).every((id) => ororda.has(id))) { korbara.push(f); continue; }
        // Filen har köp som är bokförda eller ändrade av byrån. Den står som nytt från kunden i Flöde.
        const { error: kFel } = await supabase.from('bokforing_underlag').update({ kund_svar_at: new Date().toISOString() }).in('id', filerFor(f));
        if (kFel) throw new Error(kFel.message);
        await markera(supabase, [f.id], { behandlad_at: new Date().toISOString(), behandling_fel: 'Underlaget har redan bokförda köp. Kör om det i Flöde för att läsa den nya filen.' });
      }
      const attKora = [...new Set(korbara.flatMap((f) => [...filerFor(f), ...(filerFor(f).length ? [] : f.svar?.filer ?? [])]))];
      if (attKora.length) {
        try {
          const korning = await startaProv(supabase, userId, attKora, { modell: FLODESMODELLER[0] });
          await markera(supabase, korbara.map((f) => f.id), { korning });
          ut.igenOm = 60;
        } catch (err) {
          for (const f of korbara) await misslyckades(supabase, f, err);
          ut.igenOm ??= 300;
        }
      } else await markera(supabase, korbara.map((f) => f.id), { behandlad_at: new Date().toISOString() });
    }

    const svar = new Map<string, string>();
    for (const f of enskilda) for (const id of kvarFor(f)) svar.set(id, [svar.get(id), svaretSomText(f)].filter(Boolean).join('\n'));
    const nu = [...svar.keys()].slice(0, KOP_PER_ANROP);
    if (nu.length) {
      const r = await bokforKundsvar(supabase, userId, new Map(nu.map((id) => [id, svar.get(id)!])));
      ut.omkonterade = r.provade;
      ut.bokforda = r.bokforda;
      // Felen gäller enskilda köp: de prövas igen, högst MAX_FORSOK gånger
      if (r.fel.length) {
        for (const f of enskilda.filter((x) => x.transaktion_ids.some((id) => r.fel.some((e) => e.id === id)))) await misslyckades(supabase, f, r.fel.map((e) => e.text).join(' · '));
      }
    }
    // Klara: alla köpen är bokförda, borta eller prövade efter svaret
    const { data: efter, error: eFel } = await lasLage(supabase, userId, enskilda.flatMap((f) => f.transaktion_ids));
    if (eFel) throw new Error(eFel);
    for (const f of enskilda) {
      const kvar = f.transaktion_ids.some((id) => {
        const t = efter.get(id);
        return !!t && !t.klar && !(t.provad && t.provad > (f.besvarad_at ?? ''));
      });
      if (!kvar) await markera(supabase, [f.id], { behandlad_at: new Date().toISOString(), behandling_fel: null });
      else if (f.forsok < MAX_FORSOK) ut.igenOm ??= 5;
    }
    return ut;
  } catch (err) {
    lasfel = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    await slappLas(supabase, userId, 'behandlas_at', lasfel);
  }
}

/** Ett svar som inte gick att behandla. Efter MAX_FORSOK får byrån ta det. */
async function misslyckades(supabase: SupabaseClient, f: Kundfraga, err: unknown) {
  f.forsok++;
  await markera(supabase, [f.id], {
    forsok: f.forsok, behandling_fel: (err instanceof Error ? err.message : String(err)).slice(0, 500),
    ...(f.forsok >= MAX_FORSOK ? { behandlad_at: new Date().toISOString() } : {}),
  });
}

/** Var köpen står: bokförda eller avgjorda av byrån (klar), och när de senast konterades om. */
async function lasLage(supabase: SupabaseClient, userId: string, ids: string[]) {
  const ut = new Map<string, { klar: boolean; provad: string | null; underlagId: string | null }>();
  for (const del of iDelar([...new Set(ids)], 200)) {
    const [tx, ver] = await Promise.all([
      supabase.from('transaktioner').select('id, underlag_id, tillrackligt, byrans_kontering, dublett_av, dublett_orsak').eq('user_id', userId).in('id', del),
      supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', del),
    ]);
    const fel = tx.error ?? ver.error;
    if (fel) return { data: ut, error: fel.message };
    const bokforda = new Set((ver.data ?? []).map((v) => v.transaktion_id as string));
    for (const t of tx.data ?? []) {
      ut.set(t.id, {
        klar: bokforda.has(t.id) || !!t.byrans_kontering || !!t.dublett_av || !!t.dublett_orsak,
        provad: (t.tillrackligt as { provad_at?: string } | null)?.provad_at ?? null,
        underlagId: t.underlag_id,
      });
    }
  }
  return { data: ut, error: null as string | null };
}

/** Kunderna med svar som väntat så länge att kön borde ha tagit dem. Till morgonens cron. */
export async function kunderMedSvar(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase.from('kundfragor').select('user_id').eq('status', 'besvarad').is('behandlad_at', null)
    .lt('besvarad_at', new Date(Date.now() - PAUS_S * 1000).toISOString()).limit(1000);
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).map((r) => r.user_id as string))];
}
