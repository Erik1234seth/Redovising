import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Det kunden själv lägger in i appen — fakturor och registreringar under
 * Bokföring (köp, försäljning, privata pengar …) — blir underlag för Flöde.
 *
 * Varje faktura och registrering skrivs som en textfil bland kundens underlag
 * (source 'appdata'), så att Flöde läser, dubblettkollar och bokför den som
 * vilken fil som helst. Kunden ser inte filerna i sin underlagslista.
 *
 * Synken körs innan Flöde räknar fram vad som ska köras:
 *   ny       → en ny fil
 *   ändrad   → filen byts och körs om (det Flöde bokfört från den ersätts)
 *   borttagen (eller blivit en offert) → filen raderas, med det som bokförts från den
 *
 * Filens sökväg bär texten i en kort hash, så att en ändring syns utan att
 * filen laddas ner: <user>/app/<slag>-<id>-<hash>.txt
 */

const BUCKET = 'bokforing-underlag';
export const APPDATA = 'appdata';

type Slag = 'faktura' | 'registrering';

interface Fil {
  slag: Slag;
  id: string;
  namn: string;
  text: string;
}

interface Fakturarad {
  beskrivning?: string;
  antal?: number;
  enhet?: string;
  apris?: number;
  momssats?: number;
}

const HANDELSE: Record<string, string> = {
  'kopt-nagot': 'Köp — kunden har köpt något till företaget',
  'kund-betalat': 'Försäljning — kunden har fått betalt',
  'privat-pengar': 'Privata pengar in i eller ut ur företaget',
  'skatteverket': 'Betalning till eller från Skatteverket',
  'ovrigt': 'Övrigt',
};

const rad = (etikett: string, varde: unknown) =>
  varde === null || varde === undefined || String(varde).trim() === '' ? null : `${etikett}: ${String(varde).trim()}`;

const kr = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v).toLocaleString('sv-SE', { maximumFractionDigits: 2 }));

/** Bara tecken som duger i en sökväg i lagringen. */
const sakert = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9.-]+/g, '_').slice(0, 40);

function fakturaFil(f: Record<string, any>): Fil { // eslint-disable-line @typescript-eslint/no-explicit-any
  const valuta = f.valuta || 'SEK';
  const rader = (Array.isArray(f.rader) ? f.rader : []) as Fakturarad[];
  const h = f.husavdrag as { typ?: string; procent?: number; avdrag?: number; att_betala?: number; fastighet?: string | null } | null;
  const text = [
    'Kundfaktura som kunden själv skapat och skickat i Enkla Boksluts app (kundens egen försäljning).',
    '',
    rad('Fakturanummer', f.faktura_nr),
    rad('Fakturadatum', f.faktura_datum),
    rad('Leveransdatum', f.leverans_datum),
    rad('Förfallodatum', f.forfallo_datum),
    rad('Valuta', valuta),
    rad('Köpare', f.kund_namn),
    rad('Köparens org.nr', f.kund_org_nr),
    rad('Köparens VAT-nummer', f.kund_vat_nr),
    rad('Köparens adress', [f.kund_adress, [f.kund_postnummer, f.kund_ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')),
    rad('Köparens land', f.kund_land),
    rad('Referens', f.referens),
    '',
    'Rader (à-pris exkl. moms):',
    ...rader.map((r) => `- ${r.beskrivning || '(utan beskrivning)'} · ${r.antal ?? ''} ${r.enhet ?? ''} à ${kr(r.apris) ?? '?'} ${valuta} · moms ${r.momssats ?? '?'} %`.replace(/\s+/g, ' ')),
    '',
    rad(`Summa exkl. moms (${valuta})`, kr(f.belopp_exkl_moms)),
    rad(`Moms (${valuta})`, kr(f.moms_belopp)),
    rad(`Summa inkl. moms (${valuta})`, kr(f.belopp_inkl_moms)),
    h?.typ ? `${h.typ.toUpperCase()}-avdrag ${h.procent ?? ''} %: avdrag ${kr(h.avdrag) ?? '?'} ${valuta}, köparen betalar ${kr(h.att_betala) ?? '?'} ${valuta}, resten begärs från Skatteverket${h.fastighet ? ` (fastighet ${h.fastighet})` : ''}` : null,
    rad('Meddelande på fakturan', f.meddelande),
  ].filter((r) => r !== null).join('\n');
  const namn = `Faktura ${f.faktura_nr ?? ''}${f.kund_namn ? ` till ${f.kund_namn}` : ''} (skapad i appen)`.replace(/\s+/g, ' ');
  return { slag: 'faktura', id: f.id, namn, text };
}

function registreringFil(t: Record<string, any>): Fil { // eslint-disable-line @typescript-eslint/no-explicit-any
  const vad = HANDELSE[t.haendelse_typ] ?? t.haendelse_typ ?? 'Okänd';
  const text = [
    'Registrering som kunden själv gjort i Enkla Boksluts app. Inget kvitto eller någon faktura följde med.',
    '',
    rad('Vad', vad),
    rad('Datum', t.datum),
    rad('Beskrivning', t.beskrivning),
    rad('Belopp inkl. moms (SEK)', kr(t.belopp)),
    rad('Varav moms (SEK)', kr(t.moms)),
    rad('Motpartens land', t.kund_land),
    rad('Betalningssätt', t.betalningssatt),
    rad('Kundtyp', t.kund_typ),
    rad('Övrigt', t.ovrigt),
    rad('Registrerad', String(t.created_at ?? '').slice(0, 10)),
  ].filter((r) => r !== null).join('\n');
  const kort = String(t.beskrivning ?? '').trim().slice(0, 50);
  const namn = `${vad.split(' — ')[0]} ${t.datum ?? ''}${kort ? ` ${kort}` : ''} (registrerat i appen)`.replace(/\s+/g, ' ');
  return { slag: 'registrering', id: t.id, namn, text };
}

const sokvag = (userId: string, f: Fil) =>
  `${userId}/app/${f.slag}-${f.id}-${createHash('sha1').update(f.text).digest('hex').slice(0, 10)}.txt`;

/** "<user>/app/faktura-<uuid>-<hash>.txt" → { slag, id } */
export function appdataKalla(path: string): { slag: Slag; id: string } | null {
  const m = path.match(/\/app\/(faktura|registrering)-([0-9a-f-]{36})-[0-9a-f]+\.txt$/);
  return m ? { slag: m[1] as Slag, id: m[2] } : null;
}

type Synk = { nya: number; andrade: number; borttagna: number };

/** Pågående synk per kund — Flöde räknar "att köra" två gånger samtidigt, och två synkar skulle lägga in samma fil två gånger. */
const pagaende = new Map<string, Promise<Synk>>();

/** Lägger in, byter och tar bort kundens appfiler så att de stämmer med appen. Kastar vid fel. */
export function synkaAppdata(supabase: SupabaseClient, userId: string): Promise<Synk> {
  const finns = pagaende.get(userId);
  if (finns) return finns;
  const p = synka(supabase, userId).finally(() => pagaende.delete(userId));
  pagaende.set(userId, p);
  return p;
}

async function synka(supabase: SupabaseClient, userId: string): Promise<Synk> {
  const [fakt, reg, bef] = await Promise.all([
    supabase.from('fakturor')
      .select('id, faktura_nr, faktura_datum, leverans_datum, forfallo_datum, valuta, kund_namn, kund_org_nr, kund_vat_nr, kund_adress, kund_postnummer, kund_ort, kund_land, referens, rader, belopp_exkl_moms, moms_belopp, belopp_inkl_moms, husavdrag, meddelande')
      .eq('user_id', userId).eq('dokumenttyp', 'faktura').limit(5000),
    supabase.from('bokforing_transaktioner')
      .select('id, haendelse_typ, datum, beskrivning, belopp, moms, kund_land, betalningssatt, kund_typ, ovrigt, created_at')
      .eq('user_id', userId).limit(5000),
    supabase.from('bokforing_underlag').select('id, file_path').eq('user_id', userId).eq('source', APPDATA).limit(10000),
  ]);
  if (fakt.error) throw new Error(`Kunde inte läsa fakturorna: ${fakt.error.message}`);
  if (reg.error) throw new Error(`Kunde inte läsa registreringarna: ${reg.error.message}`);
  if (bef.error) throw new Error(`Kunde inte läsa appfilerna: ${bef.error.message}`);

  const filer = [...(fakt.data ?? []).map(fakturaFil), ...(reg.data ?? []).map(registreringFil)];
  const befintliga = new Map<string, { id: string; file_path: string }>();
  const overblivna: { id: string; file_path: string }[] = [];
  for (const u of bef.data ?? []) {
    const k = appdataKalla(u.file_path);
    const nyckel = k ? `${k.slag}|${k.id}` : null;
    if (nyckel && !befintliga.has(nyckel)) befintliga.set(nyckel, u);
    else overblivna.push(u);
  }

  let nya = 0;
  let andrade = 0;
  const nu = new Date().toISOString();
  for (const f of filer) {
    const nyckel = `${f.slag}|${f.id}`;
    const path = sokvag(userId, f);
    const finns = befintliga.get(nyckel);
    befintliga.delete(nyckel);
    if (finns?.file_path === path) continue;

    const bytes = Buffer.from(f.text, 'utf8');
    const { error: upFel } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: 'text/plain; charset=utf-8', upsert: true });
    if (upFel) throw new Error(`Kunde inte spara ${f.namn}: ${upFel.message}`);
    const falt = { file_name: `${f.namn}.txt`, namn: f.namn, file_path: path, file_size: bytes.length };

    if (finns) {
      // Ändrad i appen: körs om i Flöde, som ersätter det som bokförts från filen
      const { error } = await supabase.from('bokforing_underlag').update({ ...falt, flode_at: null }).eq('id', finns.id);
      if (error) throw new Error(`Kunde inte uppdatera ${f.namn}: ${error.message}`);
      await supabase.storage.from(BUCKET).remove([finns.file_path]);
      andrade++;
    } else {
      const { error } = await supabase.from('bokforing_underlag').insert({
        ...falt,
        user_id: userId,
        mime_type: 'text/plain',
        source: APPDATA,
        sortering: 'underlag',
        sortering_orsak: 'Skapat av kunden i appen',
        sortering_at: nu,
        komprimerad_at: nu,
      });
      if (error) throw new Error(`Kunde inte spara ${f.namn}: ${error.message}`);
      nya++;
    }
  }

  // Borttaget i appen (eller blivit en offert): filen och det som bokförts från den tas bort
  const bort = [...befintliga.values(), ...overblivna];
  if (bort.length) {
    await supabase.storage.from(BUCKET).remove(bort.map((u) => u.file_path));
    const { error } = await supabase.from('bokforing_underlag').delete().in('id', bort.map((u) => u.id));
    if (error) throw new Error(`Kunde inte ta bort appfilerna: ${error.message}`);
  }
  return { nya, andrade, borttagna: bort.length };
}

/** Kunderna som har något i appen att synka. */
export async function kunderMedAppdata(supabase: SupabaseClient): Promise<string[]> {
  const [f, t, u] = await Promise.all([
    supabase.from('fakturor').select('user_id').eq('dokumenttyp', 'faktura').limit(20000),
    supabase.from('bokforing_transaktioner').select('user_id').limit(20000),
    supabase.from('bokforing_underlag').select('user_id').eq('source', APPDATA).limit(20000),
  ]);
  return [...new Set([...(f.data ?? []), ...(t.data ?? []), ...(u.data ?? [])].map((r) => r.user_id).filter(Boolean))];
}
