import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { befintligaVerifikationsnycklar, importSieUnderlag, verifikationsnyckel } from '@/lib/sie/import';
import { isSieFile } from '@/lib/sie/parse';
import { byggMejlkontext } from '@/lib/mejlkontext';
import { markeraDubbletter } from './dubbletter';
import { arVarAdress } from '@/lib/underlag/var-fil';
import { extraheraTransaktioner, kanLasasAvAi, type ExtraheradTransaktion, type ExtraheradVerifikation } from './extract';
import { arKontoutdrag, type Underlagstyp } from './normalisera';
import { FLYTTAD_FOR_HAND } from '@/lib/underlag/sortering';
import { definieraUnderlag } from '@/lib/underlag/definiera';
import { dokumentetsSidor } from '@/lib/underlag/sidor';

/**
 * Kör AI-avläsningen på ett underlag och sparar resultatet hos kunden.
 *
 * Startas för hand från adminpanelen — Erik markerar filerna och kör. Till
 * skillnad från SIE-importen, som sker av sig själv när filen kommer in,
 * kostar det här pengar per fil och ska ske när någon vill det.
 *
 * AI:n avgör vad filen är, med steget Definieras svar som utgångsläge. Ett kvitto eller kontoutdrag blir transaktioner,
 * ett redan bokfört underlag blir verifikationer med kontona som står i det.
 * En fil som inte är ett underlag alls — en NE-bilaga, ett avtal — sorteras
 * till övriga filer, och ingenting läses ut ur den.
 *
 * Körs en fil om igen ersätts det som lästes ut förra gången, oavsett vilken
 * sort det blev då. Utfallet skrivs på underlagsraden — transaktioner_* eller
 * verifikationer_* — så att det syns per fil vad den gav.
 */

const BUCKET = 'bokforing-underlag';
const CHUNK = 500;

export interface TransaktionResultat {
  typ: Underlagstyp;
  antal: number;
  /** Verifikationer som redan fanns hos kunden och inte lades in igen. */
  dubbletter?: number;
  /** Sandlådans rad om vad den läste — tom för bilder och PDF. */
  notering?: string;
  /** Vad filen är, när den sorterats som övrigt. */
  vad?: string;
  /** Det som sorterades bort eller inte gick att tolka — sparas på underlaget. */
  varningar?: string[];
  fel?: string;
}

interface UnderlagRad {
  id: string;
  user_id: string | null;
  sender_email: string | null;
  file_name: string;
  file_path: string;
  mime_type: string | null;
  sortering: string | null;
  sortering_orsak: string | null;
  definition: { kategori?: string; dokumenttyp?: string; sida?: number | null; antalSidor?: number | null } | null;
  /** Sida i ett dokument som läses ut med huvudunderlaget, se `@/lib/underlag/sidor`. */
  del_av: string | null;
  sidor_saknas: number[] | null;
  /** När Flöde skrev underlagets transaktioner (@/lib/kontering/omgang/skriv). */
  flode_at: string | null;
}

const UNDERLAG_KOLUMNER = 'id, user_id, sender_email, file_name, file_path, mime_type, sortering, sortering_orsak, definition, del_av, sidor_saknas, flode_at';

export async function lasUtTransaktioner(
  supabase: SupabaseClient,
  underlagId: string,
): Promise<TransaktionResultat> {
  const hamta = () => supabase.from('bokforing_underlag').select(UNDERLAG_KOLUMNER).eq('id', underlagId).maybeSingle<UnderlagRad>();
  let { data: hamtad, error } = await hamta();
  if (error) throw new Error(`Kunde inte läsa underlaget: ${error.message}`);
  if (!hamtad) throw new Error('Underlaget finns inte');
  // Flöde äger underlaget när det har körts där — en avläsning här skulle
  // ersätta dess konterade transaktioner med okonterade
  if (hamtad.flode_at) throw new Error(`${hamtad.file_name} är läst av Flöde — kör om filen i Flöde i personkortet`);

  // Definiera känner igen sidor som hör ihop. Har den inte hunnit köras görs
  // det först, annars läses en ensam sida ut som ett eget kvitto.
  if (!hamtad.definition) {
    const namn = hamtad.file_name;
    await definieraUnderlag(supabase, underlagId).catch((err) =>
      console.error(`[transaktioner] kunde inte definiera ${namn}:`, err instanceof Error ? err.message : err));
    ({ data: hamtad, error } = await hamta());
    if (error || !hamtad) throw new Error(`Kunde inte läsa underlaget: ${error?.message ?? 'det finns inte'}`);
  }
  const row = hamtad;

  // Våra egna filer är kopior av kundens underlag — utlästa skulle de bokföras två gånger
  if (arVarAdress(row.sender_email)) {
    throw new Error(`${row.file_name} är skickad av oss och används bara som kontext, inte som underlag`);
  }

  if (!kanLasasAvAi(row.file_name, row.mime_type)) {
    throw new Error(`${row.file_name} är inte en filtyp vi kan läsa av (bild, PDF, Excel eller CSV)`);
  }

  let kraschade = false;
  let result = await lasRad(supabase, row).catch((err): TransaktionResultat => {
    kraschade = true;
    return { typ: 'transaktioner', antal: 0, fel: err instanceof Error ? err.message : 'Okänt fel' };
  });

  const nu = new Date().toISOString();

  // Avbröts körningen innan något sparats ligger förra resultatet kvar, och
  // då ska bara felet skrivas — inte det gamla nollställas
  if (kraschade) {
    await supabase.from('bokforing_underlag').update({
      transaktioner_utlasta_at: nu,
      transaktioner_fel: result.fel,
    }).eq('id', row.id);
    return result;
  }

  // Har Erik lagt filen bland underlagen själv gäller det, även om AI:n
  // tycker att den är något annat
  const handsorterad = row.sortering_orsak === FLYTTAD_FOR_HAND;
  if (result.typ === 'ovrigt' && handsorterad && row.sortering === 'underlag') {
    result = { typ: 'transaktioner', antal: 0, fel: `AI:n hittade inga transaktioner — den tror att filen är ${result.vad || 'något annat än ett underlag'}` };
  }

  if (result.typ === 'ovrigt') {
    await supabase.from('bokforing_underlag').update({
      sortering: 'ovrigt',
      sortering_orsak: result.vad || 'Inget underlag för bokföringen',
      sortering_at: nu,
      transaktioner_utlasta_at: nu,
      transaktioner_antal: 0,
      ai_beskrivning: result.notering || null,
      transaktioner_fel: null,
      varningar: null,
      verifikationer_inlagda_at: null,
      verifikationer_antal: null,
      verifikationer_dubbletter: null,
      verifikationer_fel: null,
    }).eq('id', row.id);
    return result;
  }

  const sortering = handsorterad ? {} : { sortering: 'underlag', sortering_orsak: 'Avläst med AI', sortering_at: nu };

  // Bara en av sorterna gäller för filen. Den andra nollställs, annars visar
  // panelen kvar vad en tidigare körning gav.
  await supabase.from('bokforing_underlag').update(result.typ === 'verifikationer' ? {
    ...sortering,
    verifikationer_inlagda_at: nu,
    verifikationer_antal: result.antal,
    verifikationer_dubbletter: result.dubbletter ?? 0,
    verifikationer_fel: result.fel ?? null,
    varningar: result.varningar?.length ? result.varningar : null,
    transaktioner_utlasta_at: null,
    transaktioner_antal: null,
    ai_beskrivning: result.notering || null,
    transaktioner_fel: null,
  } : {
    ...sortering,
    transaktioner_utlasta_at: nu,
    transaktioner_antal: result.antal,
    ai_beskrivning: result.notering || null,
    transaktioner_fel: result.fel ?? null,
    varningar: result.varningar?.length ? result.varningar : null,
    verifikationer_inlagda_at: null,
    verifikationer_antal: null,
    verifikationer_dubbletter: null,
    verifikationer_fel: null,
  }).eq('id', row.id);

  return result;
}

/**
 * Läser in verifikationerna ur ett underlag som Flöde sett är redan bokfört —
 * en verifikationslista, grundbok eller dagbok ur ett bokföringsprogram.
 * SIE-filer tolkas med kod, allt annat läses av AI:n som verifikationer.
 * Körs det igen ersätts det som lästes förra gången; verifikationer som redan
 * finns hos kunden läggs inte in två gånger. Svarar med vad som hände, och
 * kastar när inget kunde läsas in. Utfallet står också på underlagsraden.
 */
export async function lasInVerifikationer(supabase: SupabaseClient, underlagId: string): Promise<string> {
  const { data: row, error } = await supabase.from('bokforing_underlag').select(UNDERLAG_KOLUMNER).eq('id', underlagId).maybeSingle<UnderlagRad>();
  if (error) throw new Error(`Kunde inte läsa underlaget: ${error.message}`);
  if (!row) throw new Error('Underlaget finns inte');

  if (isSieFile(row.file_name)) {
    // Importen läser bara filer som inte lästs in
    await supabase.from('bokforing_underlag').update({ verifikationer_inlagda_at: null }).eq('id', row.id);
    const res = await importSieUnderlag(supabase, row.id);
    if (!res) throw new Error('SIE-filen kunde inte läsas in');
    if (res.fel) throw new Error(res.fel);
    return `${res.inlagda} verifikationer inlästa ur SIE-filen${res.dubbletter ? `, ${res.dubbletter} fanns redan` : ''}.`;
  }

  if (arVarAdress(row.sender_email)) throw new Error(`${row.file_name} är skickad av oss och används bara som kontext`);
  if (!kanLasasAvAi(row.file_name, row.mime_type)) throw new Error(`${row.file_name} är inte en filtyp vi kan läsa av (PDF, Excel eller CSV)`);
  const email = row.sender_email?.trim().toLowerCase() || null;
  if (!row.user_id && !email) throw new Error('Underlaget hör varken till ett konto eller en adress');

  const { data: file, error: downloadError } = await supabase.storage.from(BUCKET).download(row.file_path);
  if (downloadError || !file) throw new Error(`Filen saknas i lagringen: ${downloadError?.message ?? 'okänt fel'}`);

  const nu = new Date().toISOString();
  try {
    const svar = await extraheraTransaktioner({
      buffer: Buffer.from(await file.arrayBuffer()),
      fileName: row.file_name,
      mimeType: row.mime_type,
      lagradSom: row.file_path.split('/').pop(),
      definition: { kategori: 'verifikationer', dokumenttyp: row.definition?.dokumenttyp ?? '' },
      userId: row.user_id,
      underlagId: row.id,
    });
    if (svar.typ !== 'verifikationer') {
      throw new Error(`AI:n läste inte filen som bokförda verifikationer utan som ${svar.typ === 'ovrigt' ? (svar.vad || 'något annat') : 'transaktioner'}`);
    }
    await rensa(supabase, row);
    const res = await sparaVerifikationer(supabase, row, email, svar.verifikationer);
    const varningar = [...svar.varningar, ...res.varningar];
    const handsorterad = row.sortering_orsak === FLYTTAD_FOR_HAND;
    await supabase.from('bokforing_underlag').update({
      ...(handsorterad ? {} : { sortering: 'underlag', sortering_orsak: 'Redan bokfört (Flöde)', sortering_at: nu }),
      verifikationer_inlagda_at: nu,
      verifikationer_antal: res.antal,
      verifikationer_dubbletter: res.dubbletter ?? 0,
      verifikationer_fel: res.fel ?? null,
      varningar: varningar.length ? varningar : null,
      transaktioner_utlasta_at: null,
      transaktioner_antal: null,
      transaktioner_fel: null,
    }).eq('id', row.id);
    if (!res.antal && res.fel) throw new Error(res.fel);
    return [
      `${res.antal} ${res.antal === 1 ? 'verifikation inläst' : 'verifikationer inlästa'}`,
      res.dubbletter ? `${res.dubbletter} fanns redan` : '',
      res.fel ?? '',
    ].filter(Boolean).join(', ') + '.';
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err);
    await supabase.from('bokforing_underlag').update({ verifikationer_fel: fel }).eq('id', row.id);
    throw err;
  }
}

/** Tar bort det som lästes ut förra gången, av båda sorterna. */
async function rensa(supabase: SupabaseClient, row: Pick<UnderlagRad, 'id'>) {
  const { error: deleteError } = await supabase.from('transaktioner').delete().eq('underlag_id', row.id);
  if (deleteError) throw new Error(`Kunde inte rensa tidigare transaktioner: ${deleteError.message}`);
  const { error: deleteVerError } = await supabase.from('verifikationer').delete().eq('underlag_id', row.id).eq('kalla', 'ai');
  if (deleteVerError) throw new Error(`Kunde inte rensa tidigare verifikationer: ${deleteVerError.message}`);
}

async function lasRad(supabase: SupabaseClient, row: UnderlagRad): Promise<TransaktionResultat> {
  // En sida i ett dokument läses ut med huvudunderlaget, och ett dokument där
  // en sida saknas väntar tills den kommit — se `@/lib/underlag/sidor`
  if (row.del_av) {
    await rensa(supabase, row);
    const { data: huvud } = await supabase.from('bokforing_underlag').select('file_name').eq('id', row.del_av).maybeSingle();
    return { typ: 'transaktioner', antal: 0, notering: `Sida ${row.definition?.sida ?? '?'} av ${row.definition?.antalSidor ?? '?'} — läses ut tillsammans med ${huvud?.file_name ?? 'dokumentets första sida'}` };
  }
  // Ett kontoutdrag är inget underlag — det som lästs ut förut tas bort, och inget läses ut
  if (arKontoutdrag(row.definition?.dokumenttyp)) {
    await rensa(supabase, row);
    return { typ: 'ovrigt', antal: 0, vad: 'Kontoutdrag', notering: 'Kontoutdrag används inte som underlag' };
  }
  if (row.sidor_saknas?.length) {
    await rensa(supabase, row);
    return { typ: 'transaktioner', antal: 0, notering: `Väntar på sida ${row.sidor_saknas.join(', ')} av ${row.definition?.antalSidor ?? '?'} innan underlaget läses ut` };
  }

  const { data: file, error: downloadError } = await supabase.storage.from(BUCKET).download(row.file_path);
  if (downloadError || !file) {
    throw new Error(`Filen saknas i lagringen: ${downloadError?.message ?? 'okänt fel'}`);
  }

  const email = row.sender_email?.trim().toLowerCase() || null;

  // Kundens mejl följer med, så att det kunden skrivit om filen — ofta ett
  // datum som saknas på kvittot — kommer med i avläsningen
  let kontoEmail: string | null = null;
  if (row.user_id) {
    const { data: profil } = await supabase.from('profiles').select('email').eq('id', row.user_id).maybeSingle();
    kontoEmail = profil?.email ?? null;
  }
  const mejl = await byggMejlkontext(supabase, { userId: row.user_id, emails: [email, kontoEmail] });

  // Dokumentets andra sidor läses med i samma avläsning
  const sidrader = await dokumentetsSidor(supabase, row.id);
  const sidor = await Promise.all(sidrader.map(async (s) => {
    const { data, error: fel } = await supabase.storage.from(BUCKET).download(s.file_path);
    if (fel || !data) throw new Error(`Sidan ${s.file_name} saknas i lagringen: ${fel?.message ?? 'okänt fel'}`);
    return { buffer: Buffer.from(await data.arrayBuffer()), fileName: s.file_name, mimeType: s.mime_type };
  }));

  const svar = await extraheraTransaktioner({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: row.file_name,
    mimeType: row.mime_type,
    lagradSom: row.file_path.split('/').pop(),
    mejl: mejl || undefined,
    definition: definitionen(row.definition),
    sidor,
    userId: row.user_id,
    underlagId: row.id,
  });
  // Samma ägarskap som SIE-verifikationerna: kontot när det finns, adressen
  // när filen bara hör ihop med en mejladress
  if (!row.user_id && !email) throw new Error('Underlaget hör varken till ett konto eller en adress');

  // Det som lästes ut förra gången ersätts — annars dubbleras raderna vid en
  // omkörning, och det är just omkörningen man vill göra när avskriften blev
  // fel. Båda sorterna rensas, ifall filen lästes som den andra sorten då.
  // De andra sidorna också: lästes en av dem ut innan den kopplades ihop med
  // dokumentet ligger det kvar där, och samma köp skulle bokföras två gånger.
  for (const s of [row, ...sidrader]) await rensa(supabase, s);

  if (svar.typ === 'ovrigt') return { typ: 'ovrigt', antal: 0, vad: svar.vad, notering: svar.notering };

  if (svar.typ === 'verifikationer') {
    const res = await sparaVerifikationer(supabase, row, email, svar.verifikationer);
    return { typ: 'verifikationer', notering: svar.notering, ...res, varningar: [...svar.varningar, ...res.varningar] };
  }

  const antal = await sparaTransaktioner(supabase, row, email, svar.transaktioner, svar.modell);
  return antal === 0
    ? { typ: 'transaktioner', antal: 0, notering: svar.notering, varningar: svar.varningar, fel: 'AI:n hittade inga transaktioner i filen' }
    : { typ: 'transaktioner', antal, notering: svar.notering, varningar: svar.varningar };
}

/** Steget Definieras svar, om det finns och är giltigt. */
function definitionen(d: UnderlagRad['definition']): { kategori: Underlagstyp; dokumenttyp: string } | null {
  const kategori = d?.kategori;
  if (kategori !== 'transaktioner' && kategori !== 'verifikationer' && kategori !== 'ovrigt') return null;
  return { kategori, dokumenttyp: d?.dokumenttyp ?? '' };
}

async function sparaTransaktioner(
  supabase: SupabaseClient,
  row: UnderlagRad,
  email: string | null,
  transaktioner: ExtraheradTransaktion[],
  modell: string,
): Promise<number> {
  if (transaktioner.length === 0) return 0;

  const rows = transaktioner.map((t, i) => ({
    id: randomUUID(),
    user_id: row.user_id,
    customer_email: email,
    underlag_id: row.id,
    radnr: i + 1,
    datum: t.datum || null,
    beskrivning: t.beskrivning,
    motpart: t.motpart || null,
    belopp: t.belopp,
    moms: t.moms,
    valuta: t.valuta,
    riktning: t.riktning,
    anteckning: t.anteckning || null,
    detaljer: t.detaljer || null,
    vat_nummer: t.vatNummer || null,
    uppgifter: t.uppgifter,
    kalla: 'ai',
    modell,
  }));

  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error: insertError } = await supabase.from('transaktioner').insert(rows.slice(i, i + CHUNK));
    if (insertError) {
      // Halva listan är värre än ingen — då tror man att filen är avläst
      await supabase.from('transaktioner').delete().eq('underlag_id', row.id);
      throw new Error(`Kunde inte spara transaktionerna: ${insertError.message}`);
    }
  }

  // Nya kvitton kan vara samma köp som redan hämtats från banken
  if (row.user_id) {
    await markeraDubbletter(supabase, row.user_id).catch((err) => console.error('[transaktioner] dubblettkollen misslyckades:', err));
  }

  return rows.length;
}

/**
 * Sparar verifikationerna ur ett redan bokfört underlag.
 *
 * Bara de som går jämnt ut sparas. AI:n skriver av siffrorna, och en
 * verifikation där debet och kredit inte möts är en felläsning — den ska inte
 * hamna i bokföringen. De som inte gick ihop räknas upp i felet på filen.
 *
 * Finns verifikationen redan hos kunden, från en SIE-fil eller en annan
 * avläsning, läggs den inte in igen. Det kräver ett verifikationsnummer —
 * utan det går det inte att säga att två är samma.
 */
async function sparaVerifikationer(
  supabase: SupabaseClient,
  row: UnderlagRad,
  email: string | null,
  verifikationer: ExtraheradVerifikation[],
): Promise<Omit<TransaktionResultat, 'typ' | 'notering'> & { varningar: string[] }> {
  if (verifikationer.length === 0) {
    return { antal: 0, dubbletter: 0, varningar: [], fel: 'AI:n hittade inga verifikationer i filen' };
  }

  const obalanserade = verifikationer.filter((v) => !v.balanserad);
  const balanserade = verifikationer.filter((v) => v.balanserad);

  const owner = row.user_id
    ? { column: 'user_id' as const, value: row.user_id }
    : { column: 'customer_email' as const, value: email! };
  const befintliga = await befintligaVerifikationsnycklar(supabase, owner);

  const nya = balanserade.filter((v) => {
    const key = verifikationsnyckel(v);
    if (!key) return true;
    if (befintliga.has(key)) return false;
    befintliga.add(key); // samma nummer två gånger i samma fil räknas också som dubblett
    return true;
  });

  const vers = nya.map((v) => ({
    id: randomUUID(),
    user_id: row.user_id,
    customer_email: email,
    underlag_id: row.id,
    kalla: 'ai',
    serie: v.serie || null,
    nummer: v.nummer || null,
    datum: v.datum || null,
    text: v.text || null,
    summa: v.summa,
    balanserad: true,
  }));

  const rader = nya.flatMap((v, i) => v.rader.map((r, radnr) => ({
    verifikation_id: vers[i].id,
    radnr,
    konto: r.konto,
    kontonamn: r.kontonamn || null,
    belopp: r.belopp,
    text: r.text || null,
    objekt: [],
    borttagen: false,
    tillagd: false,
  })));

  try {
    for (let i = 0; i < vers.length; i += CHUNK) {
      const { error } = await supabase.from('verifikationer').insert(vers.slice(i, i + CHUNK));
      if (error) throw new Error(`Kunde inte spara verifikationer: ${error.message}`);
    }
    for (let i = 0; i < rader.length; i += CHUNK) {
      const { error } = await supabase.from('verifikation_rader').insert(rader.slice(i, i + CHUNK));
      if (error) throw new Error(`Kunde inte spara konteringsrader: ${error.message}`);
    }
  } catch (err) {
    // Halva filen inlagd är värre än ingen — städa bort det som hann in
    await supabase.from('verifikationer').delete().eq('underlag_id', row.id).eq('kalla', 'ai');
    throw err;
  }

  const namn = (v: ExtraheradVerifikation) => `${v.serie}${v.nummer}`.trim() || v.datum || v.text || '?';
  const fel = obalanserade.length
    ? `${obalanserade.length} av ${verifikationer.length} verifikationer gick inte jämnt ut och lades inte in: `
      + obalanserade.slice(0, 10).map(namn).join(', ')
      + (obalanserade.length > 10 ? ' …' : '')
    : undefined;

  // Utan nummer och datum går det inte att se om verifikationen redan finns
  const okollade = nya.filter((v) => !verifikationsnyckel(v)).length;
  const varningar = okollade
    ? [`${okollade} ${okollade === 1 ? 'verifikation saknar' : 'verifikationer saknar'} nummer eller datum och kunde inte kollas mot dubbletter`]
    : [];

  return { antal: vers.length, dubbletter: balanserade.length - nya.length, fel, varningar };
}
