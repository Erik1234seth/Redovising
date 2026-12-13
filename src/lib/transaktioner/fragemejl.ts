import type { SupabaseClient } from '@supabase/supabase-js';
import { handleGeneralQuestion } from '@/lib/inmail/handlers/general-question';
import { smsKontextForMejl } from '@/lib/inkorg/kontext';
import type { Tillrackligt } from './tillrackligt';
import { hamtaInstruktioner, kontextFor, reglerText } from './instruktioner';
import { svenskDag } from '@/lib/dagskassa';
import { FLODESMODELLER, TIDIGARE_FLODESMODELLER } from '@/lib/kontering/omgang/leverantor';
import { idag, obetaldaFakturor } from '@/lib/kontering/kontantfaktura';

/**
 * Frågemejlet till kunden om det som saknas efter "Tillräckligt?".
 *
 * Frågorna samlas per kund, och kunden får ett mejl per dygn med alla
 * transaktioner vi har frågor om — inte ett mejl per underlag. Apps Script
 * (fragemejl.gs) kör `skrivAllaFragemejl` kl 18 varje dag.
 *
 * Mejlet blir ett utkast i inkorgen — inget går ut förrän någon trycker
 * Skicka där. Samma AI som svarar på kundernas mejl skriver det, med hela
 * mejlhistoriken, så att den inte frågar om sådant kunden redan svarat på.
 *
 * Vilket mejl en transaktion frågats om i står i `fraga_utkast_id`. Den
 * frågas om igen bara om utkastet aldrig skickades: ett kvarliggande utkast
 * från igår slängs och dess frågor kommer med i dagens.
 *
 * Samma mejl frågar om kontantmetodens fakturor som passerat förfallodagen
 * utan att betalningen syns (betalfragorAttStalla).
 *
 * Samma mejl ber om sidor som saknas i ett dokument som skannats sida för
 * sida (`bokforing_underlag.sidor_saknas`, se `@/lib/underlag/sidor`). Där
 * väntar vi ett dygn — sidan kommer ofta strax efter — så ett underlag som
 * kom in i dag frågas om först kl 18 i morgon.
 */

interface Sidfraga {
  id: string;
  user_id: string;
  file_name: string;
  created_at: string;
  definition: { dokumenttyp?: string; dokumentnummer?: string | null; motpart?: string | null; datum?: string | null; antalSidor?: number | null } | null;
  sidor_saknas: number[];
  sidor_fraga_utkast_id: string | null;
}

interface Rad {
  id: string;
  user_id: string;
  underlag_id: string | null;
  datum: string | null;
  beskrivning: string | null;
  motpart: string | null;
  belopp: number;
  valuta: string | null;
  riktning: string;
  tillrackligt: Tillrackligt | null;
  fraga_utkast_id: string | null;
  /** Mejlet om osäkra: varför konteringen är gul (flaggorna och AI:ns motivering), när inget står under saknas. */
  osaker?: string;
  /** Mejlet om osäkra: transaktionen har varit med i ett mejl som skickats, utan att den blivit löst. */
  fragad?: boolean;
  /**
   * Kontantmetoden: fakturan har passerat förfallodagen utan att betalningen
   * syns, och kunden frågas om den betalats (`bokforing_underlag.betal_fraga_utkast_id`).
   */
  betalfraga?: { utkastId: string | null };
}

/** Vilket mejl som skrivs: kl 18-mejlet om det som saknas, eller mejlet om osäkra från Flöde. */
type Lage = 'saknas' | 'osakra';

const kr = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Utkast som inte gått iväg. Deras frågor är inte ställda. */
const EJ_SKICKAD = ['draft', 'discarded', 'failed'];

/** Transaktionerna vi har frågor om och inte frågat om än, för en kund eller alla. */
async function fragorAttStalla(supabase: SupabaseClient, userId?: string): Promise<Rad[]> {
  let q = supabase.from('transaktioner')
    .select('id, user_id, underlag_id, datum, beskrivning, motpart, belopp, valuta, riktning, tillrackligt, fraga_utkast_id')
    .eq('tillrackligt->>status', 'saknar').is('dublett_av', null).not('user_id', 'is', null)
    .order('datum', { ascending: true }).limit(1000);
  if (userId) q = q.eq('user_id', userId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  let rader = ((data ?? []) as Rad[]).filter((t) => t.tillrackligt?.saknas?.length);
  if (!rader.length) return [];

  const ids = rader.map((t) => t.id);
  const utkastIds = [...new Set(rader.map((t) => t.fraga_utkast_id).filter(Boolean))] as string[];
  const [{ data: verif, error: vFel }, { data: utkast, error: uFel }] = await Promise.all([
    supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', ids),
    utkastIds.length ? supabase.from('mejl_utkast').select('id, status').in('id', utkastIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (vFel ?? uFel) throw new Error((vFel ?? uFel)!.message);
  // Bokförd för hand ändå: då finns inget att fråga om
  const bokforda = new Set((verif ?? []).map((v) => v.transaktion_id));
  const stalld = new Set((utkast ?? []).filter((u) => !EJ_SKICKAD.includes(u.status)).map((u) => u.id));
  rader = rader.filter((t) => !bokforda.has(t.id) && !(t.fraga_utkast_id && stalld.has(t.fraga_utkast_id)));
  return rader;
}

/**
 * Kontantmetodens fakturor som passerat förfallodagen utan att betalningen
 * syns — inget betaldatum på underlaget och ingen matchad bankrad
 * (@/lib/kontering/kontantfaktura). Kunden frågas en gång per underlag, och
 * aldrig före förfallodagen (Eriks beslut 2026-12-13). Utan förfallodag
 * frågas kunden 30 dagar efter fakturadatumet.
 */
async function betalfragorAttStalla(supabase: SupabaseClient, userId?: string): Promise<Rad[]> {
  const dag = idag();
  // Frågan markeras på underlaget — utan underlag skulle den ställas varje dag
  const obetalda = (await obetaldaFakturor(supabase, userId)).filter((t) => t.underlag_id && t.fragaFran <= dag && !t.fragad);
  return obetalda.map(({ kf, fragaFran: _f, fragad: _g, betalUtkastId, ...t }) => {
    const nar = kf.forfallodatum ? `förfallodagen ${kf.forfallodatum}` : `fakturadatumet ${kf.fakturadatum}`;
    const fraga = t.riktning === 'in'
      ? { vad: 'om kunden har betalat fakturan, och i så fall vilket datum pengarna kom in', varfor: `kunden bokför enligt kontantmetoden, så fakturan bokförs när den är betald — ${nar} har passerat och vi ser ingen betalning` }
      : { vad: 'om fakturan är betald, och i så fall vilket datum', varfor: `kunden bokför enligt kontantmetoden, så fakturan bokförs när den är betald — ${nar} har passerat och vi ser ingen betalning` };
    return { ...t, tillrackligt: { ...(t.tillrackligt ?? {}), saknas: [fraga] } as Tillrackligt, betalfraga: { utkastId: betalUtkastId } };
  });
}

/** Kl 18-mejlets frågor: det som saknas och betalningarna, en rad per transaktion. */
function slaIhop(saknas: Rad[], betal: Rad[]): Rad[] {
  const ut = [...saknas];
  for (const b of betal) {
    const finns = ut.find((t) => t.id === b.id);
    if (!finns) { ut.push(b); continue; }
    finns.tillrackligt = { ...finns.tillrackligt!, saknas: [...(finns.tillrackligt?.saknas ?? []), ...(b.tillrackligt?.saknas ?? [])] };
    finns.betalfraga = b.betalfraga;
  }
  return ut;
}

/**
 * Mejlet om osäkra (knappen i Flöde): kundens gula konteringar från Flöde som
 * byrån inte godkänt eller valt konto för, och som inte är dubbletter eller
 * bokförda. Röda (Stopp) är byråns att lösa.
 *
 * En transaktion som redan varit med i ett skickat mejl tas med igen: kunden kan
 * ha missat frågan, och byrån väljer själv när det är dags att fråga på nytt.
 * Sådana har `fragad` satt.
 */
export async function osakraAttFraga(supabase: SupabaseClient, userId: string): Promise<Rad[]> {
  const { data: konteringar, error: kFel } = await supabase.from('konteringar')
    .select('transaktion_id, motivering, flaggor').eq('user_id', userId).in('modell', [...FLODESMODELLER, ...TIDIGARE_FLODESMODELLER]).eq('omdome', 'gul').limit(1000);
  if (kFel) throw new Error(kFel.message);
  // Varför den är gul — flaggorna, där det modellen är osäker på står — och konteringens motivering
  const motivering = new Map((konteringar ?? []).map((k) => {
    const varfor = ((k.flaggor ?? []) as { typ?: string; text?: string }[])
      .filter((f) => f.typ !== 'saknas' && f.text).map((f) => f.text).join(' ');
    const mot = String(k.motivering ?? '');
    return [k.transaktion_id as string, [varfor, mot && `Konteringen: ${mot}`].filter(Boolean).join(' ')];
  }));
  if (!motivering.size) return [];

  const { data, error } = await supabase.from('transaktioner')
    .select('id, user_id, underlag_id, datum, beskrivning, motpart, belopp, valuta, riktning, tillrackligt, fraga_utkast_id')
    .eq('user_id', userId).in('id', [...motivering.keys()]).is('dublett_av', null).is('byrans_kontering', null)
    .order('datum', { ascending: true });
  if (error) throw new Error(error.message);
  let rader = (data ?? []) as Rad[];
  if (!rader.length) return [];

  const ids = rader.map((t) => t.id);
  const utkastIds = [...new Set(rader.map((t) => t.fraga_utkast_id).filter(Boolean))] as string[];
  const [{ data: verif, error: vFel }, { data: utkast, error: uFel }] = await Promise.all([
    supabase.from('verifikationer').select('transaktion_id').in('transaktion_id', ids),
    utkastIds.length ? supabase.from('mejl_utkast').select('id, status').in('id', utkastIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (vFel ?? uFel) throw new Error((vFel ?? uFel)!.message);
  const bokforda = new Set((verif ?? []).map((v) => v.transaktion_id));
  const stalld = new Set((utkast ?? []).filter((u) => !EJ_SKICKAD.includes(u.status)).map((u) => u.id));
  rader = rader.filter((t) => !bokforda.has(t.id));
  return rader.map((t) => ({ ...t, osaker: motivering.get(t.id), fragad: !!(t.fraga_utkast_id && stalld.has(t.fraga_utkast_id)) }));
}

/**
 * Kundens underlag från samma period som frågorna som gick att bokföra utan
 * frågor — så att mejlet kan säga att resten var tydligt. Perioden börjar två
 * veckor före det äldsta underlaget vi frågar om.
 */
async function tydligaUnderlag(supabase: SupabaseClient, userId: string, fragaFran: string | null): Promise<number> {
  if (!fragaFran) return 0;
  const fran = new Date(new Date(fragaFran).getTime() - 14 * 86_400_000).toISOString();
  const { data: underlag } = await supabase.from('bokforing_underlag').select('id')
    .eq('user_id', userId).is('del_av', null).gte('created_at', fran).limit(1000);
  const ids = (underlag ?? []).map((u) => u.id);
  if (!ids.length) return 0;
  const { data: trans } = await supabase.from('transaktioner').select('underlag_id, tillrackligt, dublett_av').in('underlag_id', ids);
  const perFil = new Map<string, boolean>();
  for (const t of trans ?? []) {
    if (t.dublett_av) continue;
    const ok = (t.tillrackligt as { status?: string } | null)?.status === 'tillrackligt';
    perFil.set(t.underlag_id, (perFil.get(t.underlag_id) ?? true) && ok);
  }
  return [...perFil.values()].filter(Boolean).length;
}

/**
 * Byråns senast skickade frågemejl till andra kunder, så att AI:n får känslan
 * för hur Erik skriver dem. Det som skickats är Eriks text: han redigerar
 * utkastet innan han trycker Skicka. Kundens egna mejl finns redan i historiken.
 */
async function tidigareFragemejl(supabase: SupabaseClient, userId: string, antal = 5): Promise<string> {
  const [{ data: tx }, { data: ul }] = await Promise.all([
    supabase.from('transaktioner').select('fraga_utkast_id').not('fraga_utkast_id', 'is', null).neq('user_id', userId).limit(5000),
    supabase.from('bokforing_underlag').select('sidor_fraga_utkast_id').not('sidor_fraga_utkast_id', 'is', null).neq('user_id', userId).limit(2000),
  ]);
  const ids = [...new Set([...(tx ?? []).map((t) => t.fraga_utkast_id), ...(ul ?? []).map((u) => u.sidor_fraga_utkast_id)])] as string[];
  if (!ids.length) return '';
  const { data } = await supabase.from('mejl_utkast').select('text, sent_at')
    .in('id', ids).eq('status', 'sent').order('sent_at', { ascending: false }).limit(antal);
  return (data ?? []).filter((m) => m.text?.trim())
    .map((m, i) => `[Tidigare frågemejl ${i + 1} — ${String(m.sent_at).slice(0, 10)}]\n${m.text.trim()}`).join('\n\n');
}

/** Dokument där sidor saknas, inkomna före i dag och inte frågade om än. */
async function sidorAttFraga(supabase: SupabaseClient, userId?: string): Promise<Sidfraga[]> {
  let q = supabase.from('bokforing_underlag')
    .select('id, user_id, file_name, created_at, definition, sidor_saknas, sidor_fraga_utkast_id')
    .not('sidor_saknas', 'is', null).is('del_av', null).not('user_id', 'is', null).limit(500);
  if (userId) q = q.eq('user_id', userId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const idag = svenskDag(new Date());
  let rader = ((data ?? []) as Sidfraga[]).filter((u) => u.sidor_saknas?.length && svenskDag(new Date(u.created_at)) < idag);

  const utkastIds = [...new Set(rader.map((u) => u.sidor_fraga_utkast_id).filter(Boolean))] as string[];
  if (utkastIds.length) {
    const { data: utkast, error: uFel } = await supabase.from('mejl_utkast').select('id, status').in('id', utkastIds);
    if (uFel) throw new Error(uFel.message);
    const stalld = new Set((utkast ?? []).filter((u) => !EJ_SKICKAD.includes(u.status)).map((u) => u.id));
    rader = rader.filter((u) => !(u.sidor_fraga_utkast_id && stalld.has(u.sidor_fraga_utkast_id)));
  }
  return rader;
}

/**
 * Mejlet om osäkra från Flöde: skrivs som ett utkast (syns också i inkorgen)
 * och skickas när byrån trycker Skicka i Flöde. Null när inget är osäkert.
 */
export async function skrivOsakraMejl(supabase: SupabaseClient, userId: string) {
  const rader = await osakraAttFraga(supabase, userId);
  if (!rader.length) return null;
  return skrivFragemejl(supabase, userId, rader, [], 'osakra');
}

/**
 * Skriver kundens frågemejl som ett utkast i inkorgen. Null när det inte
 * finns något att fråga om.
 */
export async function skrivFragemejl(
  supabase: SupabaseClient,
  userId: string,
  rader?: Rad[],
  sidfragor?: Sidfraga[],
  lage: Lage = 'saknas',
): Promise<{ utkastId: string; antal: number; till: string; amne: string; text: string } | null> {
  const fragor = rader ?? slaIhop(await fragorAttStalla(supabase, userId), await betalfragorAttStalla(supabase, userId));
  const sidor = sidfragor ?? await sidorAttFraga(supabase, userId);
  if (!fragor.length && !sidor.length) return null;

  const underlagIds = [...new Set([...fragor.map((t) => t.underlag_id), ...sidor.map((u) => u.id)].filter(Boolean))] as string[];
  const [{ data: profil }, { data: underlag, error: uFel }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email').eq('id', userId).maybeSingle(),
    underlagIds.length
      ? supabase.from('bokforing_underlag').select('id, file_name, sender_email, gmail_message_id, created_at').in('id', underlagIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (uFel) throw new Error(uFel.message);
  if (!profil) throw new Error('Kunden finns inte');
  const filer = new Map((underlag ?? []).map((u) => [u.id, u]));
  const instruktioner = await hamtaInstruktioner(supabase, { userId, underlagIds });

  // Kom allt i samma mejl blir det ett svar i den tråden, annars ett nytt mejl
  const mejlIds = [...new Set((underlag ?? []).map((u) => u.gmail_message_id))];
  const ettMejl = fragor.every((t) => t.underlag_id) && mejlIds.length === 1 ? mejlIds[0] : null;
  const { data: mejl } = ettMejl
    ? await supabase.from('mail_messages').select('gmail_message_id, gmail_thread_id, subject, body').eq('gmail_message_id', ettMejl).maybeSingle()
    : { data: null };
  // Till adressen kunden senast skickade underlag från, annars kontots
  const senaste = [...(underlag ?? [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .find((u) => u.sender_email?.trim());
  const till = (senaste?.sender_email?.trim() || profil.email?.trim() || '').toLowerCase();
  if (!till) throw new Error('Kunden har ingen mejladress');
  const amne = mejl ? (mejl.subject?.trim() || '') : 'Några frågor om bokföringen';

  // Grupperat per underlag, så att kunden ser vilket kvitto eller utdrag det gäller
  const perFil = new Map<string, Rad[]>();
  for (const t of fragor) perFil.set(t.underlag_id ?? '', [...(perFil.get(t.underlag_id ?? '') ?? []), t]);
  const block = [...perFil].map(([id, rader]) => {
    const f = filer.get(id);
    const rubrik = f ? `${f.file_name} (inskickat ${String(f.created_at).slice(0, 10)})` : 'Utan fil (bankkopplingen eller kassasystemet)';
    return `${rubrik}:\n${rader.map((t) => {
      const vem = [t.motpart, t.beskrivning].filter(Boolean).join(', ') || 'okänd transaktion';
      const belopp = `${kr.format(Number(t.belopp))} ${t.valuta && t.valuta !== 'SEK' ? t.valuta : 'kr'}`;
      const vad = t.tillrackligt?.saknas?.length
        ? t.tillrackligt.saknas.map((s) => `${s.vad} (${s.varfor})`).join('; ')
        : `vi är osäkra på bokföringen — byråns anteckning, inte till kunden: ${t.osaker || 'okänt varför'}`
          + (t.fragad ? ' (kunden har fått en fråga om den här i ett tidigare mejl men den är inte löst — fråga igen; du kan nämna kort att du frågat förut)' : '');
      const kontext = kontextFor(instruktioner, t);
      return `    • ${t.datum ?? 'okänt datum'}, ${vem}, ${belopp}${t.riktning === 'in' ? ' in' : ''}: ${vad}${kontext ? `\n      ${kontext.replace(/\n/g, '\n      ')}` : ''}`;
    }).join('\n')}`;
  });
  const sidblock = sidor.map((u) => {
    const d = u.definition;
    const vad = [d?.dokumenttyp || 'Underlag', d?.dokumentnummer ? `nr ${d.dokumentnummer}` : '', d?.motpart ? `från ${d.motpart}` : '', d?.datum ? `daterat ${d.datum}` : '']
      .filter(Boolean).join(' ');
    return `    • ${vad} (${u.file_name}, inskickat ${String(u.created_at).slice(0, 10)}): vi har inte fått sida ${u.sidor_saknas.join(', ')} av ${d?.antalSidor ?? '?'}`;
  });
  // Hur mycket som var tydligt, så att mejlet inte bara handlar om det som saknas
  const aldsta = [...(underlag ?? [])].map((u) => String(u.created_at)).sort()[0] ?? null;
  const [tydliga, tidigare] = await Promise.all([tydligaUnderlag(supabase, userId, aldsta), tidigareFragemejl(supabase, userId)]);
  const underlagKontext = (tydliga ? 'ÖVRIGA UNDERLAG: kundens övriga underlag från samma period gick att bokföra utan frågor.\n\n' : '')
    + (fragor.length ? `${lage === 'osakra' ? 'TRANSAKTIONER VI ÄR OSÄKRA PÅ' : 'TRANSAKTIONER SOM SAKNAR UPPGIFTER'} (${fragor.length} st):\n${block.join('\n\n')}\n\n` : '')
    + (sidor.length ? `UNDERLAG DÄR SIDOR SAKNAS (${sidor.length} st) — be kunden skicka de saknade sidorna, gärna som foto:\n${sidblock.join('\n')}\n\n` : '')
    // Vad mejlet ska fråga om
    + (lage === 'osakra'
      ? 'Skriv ETT mejl till kunden. Vi är osäkra på hur transaktionerna ovan ska bokföras. Fråga bara efter det vi behöver veta för att välja rätt konto och moms. '
        + 'Byråns anteckningar om varför vi är osäkra är bara till för dig: skriv dem aldrig i mejlet. '
      : 'Skriv ETT mejl till kunden om det som saknas ovan, med datum, motpart och belopp så att kunden ser vilken transaktion det gäller. ')
    + '\n\nVÄLJ VAD DU FRÅGAR OM: listan ovan är allt konteringen hade synpunkter på, inte en lista att skicka vidare. Gå igenom den som en erfaren redovisare '
    + 'som vill ha bokföringen rätt utan att jaga kunden. Fråga BARA om det absolut nödvändiga — det vi inte kan bokföra rätt utan — och ställ så FÅ frågor som möjligt:\n'
    + '- Hoppa över det som är overkill: små belopp där ett fel antagande bara ger några kronor fel i moms eller avdrag, formella brister på ett kvitto eller en faktura som inte ändrar bokföringen, '
    + 'och dokument vi klarar oss utan för att bokföra rätt. Där gör byrån ett rimligt antagande i stället, och du nämner det inte i mejlet.\n'
    + '- Välj den smidigaste lösningen för kunden. Hellre en fråga som kunden kan svara på med ett ord eller en mening (ja eller nej, vad något användes till, firmans eller privat) '
    + 'än att be om nya dokument, avtal, specifikationer eller rättade fakturor. Be bara om ett dokument när bokföringen verkligen inte går att göra rätt utan det, och då det enklaste: ett foto av kvittot räcker.\n'
    + '- Där det finns ett troligt svar kan du skriva vad vi utgår från, så att kunden bara behöver höra av sig om det är fel, i stället för att fråga.\n'
    + '- Skriv generella frågor när det går, så att en fråga besvarar flera transaktioner: vad kunden använder en viss sorts inköp till, alla köp från samma leverantör, '
    + 'om bilen i verksamheten är firmans eller privat, eller om några udda köp (till exempel tandkräm och kattmat) hör till firman. '
    + 'Ställ frågan en gång. Räkna bara upp transaktionerna (datum, motpart, belopp) när kunden behöver dem för att kunna svara — annars räcker ett par exempel.\n'
    + '- Varje fråga får en kort förklaring i vanliga ord till varför vi behöver veta det, till exempel att det avgör om momsen går att dra av eller om kostnaden hör till firman. '
    + 'En halv mening räcker, utan facktermer och utan paragrafer.\n'
    + 'Utgå från att allt är i sin ordning: förklaringen handlar om vad vi behöver uppgiften till, aldrig om varför något ser oklart eller misstänkt ut '
    + '(till exempel att en faktura är ställd till en annan person, eller att något kan vara privat). '
    + 'Ställ inga motfrågor eller dubbla frågor. Fråga inte om något annat, och aldrig om sådant kunden redan svarat på i mejlhistoriken. '
    + 'Står det BYRÅNS KONTEXT eller BYRÅNS REGLER följer du dem, och frågar inte om sådant de redan besvarar.\n\n'
    // Hur det ska låta: som Erik skriver själv, inte som en mall
    + 'SÅ SKA MEJLET LÅTA: Erik skriver det själv, mellan två andra saker, till en kund han känner. Det ska inte gå att se att en AI skrivit det. '
    + 'Skriv kort, vardagligt och rakt, som ett vanligt mejl mellan två personer. Hellre lite för kort än för putsat. '
    + 'Undvik mallfraser: inget "Tack för underlagen!", "Det mesta var tydligt", "Vi skulle bara behöva lite hjälp med några kompletteringar", '
    + '"för att kunna göra klart resten", "hjälps vi åt", "i lugn och ro" eller "Hör gärna av dig om något är oklart!". '
    + 'Efter "Hej förnamn," går du rakt på saken med en kort, enkel mening om att du gått igenom det kunden skickat och har några frågor, med egna ord som varierar från gång till gång'
    + (tydliga ? '. Att resten är bokfört kan du nämna i förbifarten om det faller sig naturligt, men det behövs inte' : '')
    + '. Inga peppiga eller överdrivet artiga ord och ingen sammanfattning. '
    + 'Skriv inte hur många underlag eller transaktioner det gäller. '
    + 'Frågorna ställs rakt och vänligt, så som man frågar en kund i verkligheten, inte inlindat. '
    + 'Listor skrivs med vanligt bindestreck, en rad per transaktion, utan punkt i slutet av raden. Rubriker eller inledande meningar över varje lista behövs bara när mejlet annars blir svårt att följa. '
    + 'Mejlet slutar när sista frågan är ställd, med en kort hälsning som i Eriks tidigare mejl.'
    + (tidigare
      ? '\n\nERIKS TIDIGARE FRÅGEMEJL till andra kunder, så som han skickade dem. Skriv som han gör: samma ton, längd, sätt att ställa frågor och samma hälsning. '
        + 'Ta bara känslan — aldrig innehållet, namn eller transaktioner därifrån. Mallfraserna ovan ska bort även om ett äldre mejl har dem.\n\n'
        + tidigare
      : '')
    + (reglerText(instruktioner, userId) ? `\n\n${reglerText(instruktioner, userId)}` : '');

  const svar = await handleGeneralQuestion({
    supabase, profile: profil, subject: amne,
    body: mejl?.body ?? '(Kunden har inte skrivit något nytt. Vi skriver till kunden om underlag som saknar uppgifter.)',
    messageId: mejl?.gmail_message_id ?? undefined,
    smsKontext: await smsKontextForMejl(supabase, till),
    underlagKontext,
    steg: 'skriv-mejl',
  });
  const text = svar.replyBody?.trim();
  if (!text) throw new Error('AI:n skrev inget');

  // Gamla utkast som aldrig skickades ersätts av det här — också andra svar i
  // samma tråd, eftersom det här mejlet svarar på kundens mejl i sin helhet
  const gamla = [...new Set([...fragor.map((t) => t.fraga_utkast_id), ...fragor.map((t) => t.betalfraga?.utkastId), ...sidor.map((u) => u.sidor_fraga_utkast_id)].filter(Boolean))] as string[];
  if (gamla.length) {
    await supabase.from('mejl_utkast').update({ status: 'discarded', updated_at: new Date().toISOString() })
      .in('id', gamla).eq('status', 'draft');
  }
  if (mejl?.gmail_thread_id) {
    await supabase.from('mejl_utkast').update({ status: 'discarded', updated_at: new Date().toISOString() })
      .eq('gmail_thread_id', mejl.gmail_thread_id).eq('status', 'draft');
  }
  // 'manuell': ett AI-utkast som svar på mejlet finns ofta redan, och det får bara finnas ett sådant
  const { data: utkast, error } = await supabase.from('mejl_utkast').insert({
    till_email: till, amne: amne || null, text,
    gmail_thread_id: mejl?.gmail_thread_id ?? null, svar_pa_message_id: mejl?.gmail_message_id ?? null, kalla: 'manuell',
  }).select('id').single();
  if (error) throw new Error(error.message);

  // En transaktion som bara har betalfrågan har inget som saknas — den markeras på underlaget
  const saknar = fragor.filter((t) => !t.betalfraga || t.tillrackligt?.status === 'saknar');
  if (saknar.length) {
    const { error: tFel } = await supabase.from('transaktioner').update({ fraga_utkast_id: utkast.id }).in('id', saknar.map((t) => t.id));
    if (tFel) throw new Error(tFel.message);
  }
  const betal = [...new Set(fragor.filter((t) => t.betalfraga && t.underlag_id).map((t) => t.underlag_id!))];
  if (betal.length) {
    const { error: bFel } = await supabase.from('bokforing_underlag').update({ betal_fraga_utkast_id: utkast.id }).in('id', betal);
    if (bFel) throw new Error(bFel.message);
  }
  if (sidor.length) {
    const { error: sFel } = await supabase.from('bokforing_underlag').update({ sidor_fraga_utkast_id: utkast.id }).in('id', sidor.map((u) => u.id));
    if (sFel) throw new Error(sFel.message);
  }
  return { utkastId: utkast.id, antal: fragor.length + sidor.length, till, amne, text };
}

/** Dygnets körning: ett frågemejl per kund som har något att fråga om. */
export async function skrivAllaFragemejl(supabase: SupabaseClient): Promise<{ kunder: number; transaktioner: number; fel: string[] }> {
  const [saknas, betal, allaSidor] = await Promise.all([fragorAttStalla(supabase), betalfragorAttStalla(supabase), sidorAttFraga(supabase)]);
  const alla = slaIhop(saknas, betal);
  const perKund = new Map<string, { rader: Rad[]; sidor: Sidfraga[] }>();
  const kund = (id: string) => perKund.get(id) ?? perKund.set(id, { rader: [], sidor: [] }).get(id)!;
  for (const t of alla) kund(t.user_id).rader.push(t);
  for (const u of allaSidor) kund(u.user_id).sidor.push(u);

  const res = { kunder: 0, transaktioner: 0, fel: [] as string[] };
  for (const [userId, { rader, sidor }] of perKund) {
    try {
      const r = await skrivFragemejl(supabase, userId, rader, sidor);
      if (r) { res.kunder++; res.transaktioner += r.antal; }
    } catch (e) {
      res.fel.push(`${userId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return res;
}
