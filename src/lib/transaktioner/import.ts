import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { befintligaVerifikationsnycklar, importSieUnderlag, verifikationsnyckel } from '@/lib/sie/import';
import { isSieFile } from '@/lib/sie/parse';
import { arVarAdress } from '@/lib/underlag/var-fil';
import { extraheraTransaktioner, kanLasasAvAi, type ExtraheradVerifikation } from './extract';
import { type Underlagstyp } from './normalisera';
import { FLYTTAD_FOR_HAND } from '@/lib/underlag/sortering';

/**
 * Läser in underlag som redan är bokförda, med kontona som står i dem. Flöde
 * startar det (@/lib/kontering/omgang/skriv); vanliga kvitton och fakturor
 * konterar Flöde självt. Utfallet skrivs på underlagsraden (verifikationer_*).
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
