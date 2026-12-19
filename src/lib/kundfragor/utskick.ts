import type { SupabaseClient } from '@supabase/supabase-js';
import { sendViaGmail } from '@/lib/emails/send-via-gmail';
import { SIGNATURE_HTML } from '@/lib/emails/signature';
import { svenskDag } from '@/lib/dagskassa';
import { rensaInaktuella, utskicksrad } from './skriv';

/**
 * Mejlen om frågorna: ett när byrån trycker Skicka i Flöde, och påminnelser
 * efter tre och sju dagar om något är obesvarat. Frågorna står inte i mejlet,
 * bara en knapp till sidan där kunden svarar.
 */

/** Dagar efter utskicket som påminnelserna går. Sedan får byrån ta det. */
export const PAMINN_EFTER = [3, 7];

const lankTillFragorna = () => (process.env.NODE_ENV === 'production' ? 'https://app.enklabokslut.se/fragor' : 'http://app.localhost:3000/fragor');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function fragemejl(fornamn: string | null, antal: number, paminnelse: boolean): { subject: string; html: string } {
  const fragor = antal === 1 ? 'en fråga' : `${antal} frågor`;
  const rad = paminnelse
    ? `Vi har fortfarande ${fragor} om dina kvitton och fakturor som vi behöver svar på för att kunna bokföra dem.`
    : `Vi har gått igenom dina kvitton och fakturor och har ${fragor} till dig.`;
  return {
    subject: paminnelse ? `Påminnelse: ${fragor} om din bokföring` : `${antal === 1 ? 'En fråga' : `${antal} frågor`} om din bokföring`,
    html: `<p>Hej${fornamn ? ` ${esc(fornamn)}` : ''},</p>
<p>${rad} Du ser kvittot bredvid frågan och svarar för det mesta med ett tryck.</p>
<p style="margin:22px 0;"><a href="${lankTillFragorna()}" style="display:inline-block; background-color:#0a233d; color:#ffffff; font-weight:700; font-size:16px; text-decoration:none; padding:14px 28px; border-radius:8px;">Svara på frågorna</a></p>
<p>Du loggar in som vanligt och kommer direkt till frågorna. Vet du inte svaret på något kan du trycka på det också, så tar vi det därifrån.</p>
${SIGNATURE_HTML}`,
  };
}

async function mottagare(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.from('profiles').select('email, full_name').eq('id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa kunden: ${error.message}`);
  const email = data?.email?.trim();
  if (!email) throw new Error('Kunden saknar mejladress.');
  return { email: email as string, fornamn: (data?.full_name as string | null)?.trim().split(/\s+/)[0] || null };
}

/** Skickar kundens förslag: de blir synliga på sidan och kunden får mejlet. */
export async function skickaFragor(supabase: SupabaseClient, userId: string): Promise<{ antal: number; till: string }> {
  const { email, fornamn } = await mottagare(supabase, userId);
  const forslag = (await rensaInaktuella(supabase, userId)).filter((f) => f.status === 'forslag');
  if (!forslag.length) throw new Error('Det finns inga frågor att skicka.');
  if (forslag.some((f) => !f.fraga.trim())) throw new Error('En av frågorna saknar text.');

  // Statusen är låset: två tryck på Skicka ger ett mejl
  const nu = new Date().toISOString();
  const { data: tagna, error } = await supabase.from('kundfragor').update({ status: 'skickad', skickad_at: nu, updated_at: nu })
    .in('id', forslag.map((f) => f.id)).eq('status', 'forslag').select('id');
  if (error) throw new Error(`Kunde inte skicka frågorna: ${error.message}`);
  if (!tagna?.length) throw new Error('Frågorna är redan skickade.');

  // Tidigare obesvarade räknas med, kunden ser alla på sidan
  const { count } = await supabase.from('kundfragor').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'skickad');
  const { subject, html } = fragemejl(fornamn, count ?? tagna.length, false);
  if (!(await sendViaGmail({ to: email, subject, html, kind: 'kundfragor' }))) {
    await supabase.from('kundfragor').update({ status: 'forslag', skickad_at: null }).in('id', tagna.map((t) => t.id)).eq('status', 'skickad');
    throw new Error('Mejlet kunde inte skickas. Frågorna ligger kvar, försök igen om en stund.');
  }
  await utskicksrad(supabase, userId);
  await supabase.from('kundfrage_utskick').update({ skickad_at: nu, till_email: email, paminnelser: 0, paminnelse_at: null }).eq('user_id', userId);
  return { antal: tagna.length, till: email };
}

const dagarSedan = (iso: string) => Math.round((Date.parse(svenskDag(new Date())) - Date.parse(svenskDag(new Date(iso)))) / 86_400_000);

/** Påminnelserna som ska gå i dag. Körs en gång om dygnet. */
export async function skickaPaminnelser(supabase: SupabaseClient, { torrkorning = false } = {}): Promise<{ skickade: string[]; fel: string[] }> {
  const { data, error } = await supabase.from('kundfrage_utskick').select('user_id, skickad_at, paminnelser')
    .not('skickad_at', 'is', null).lt('paminnelser', PAMINN_EFTER.length).limit(1000);
  if (error) throw new Error(error.message);
  const ut = { skickade: [] as string[], fel: [] as string[] };
  for (const u of data ?? []) {
    if (dagarSedan(u.skickad_at) < PAMINN_EFTER[u.paminnelser]) continue;
    try {
      const fragor = await rensaInaktuella(supabase, u.user_id);
      const kvar = fragor.filter((f) => f.status === 'skickad').length;
      if (!kvar) continue;
      // Den som är mitt i att svara får vara i fred ett dygn
      if (fragor.some((f) => f.besvarad_at && Date.now() - Date.parse(f.besvarad_at) < 86_400_000)) continue;
      if (torrkorning) { ut.skickade.push(u.user_id); continue; }
      const { email, fornamn } = await mottagare(supabase, u.user_id);
      const { data: tagen } = await supabase.from('kundfrage_utskick')
        .update({ paminnelser: u.paminnelser + 1, paminnelse_at: new Date().toISOString() })
        .eq('user_id', u.user_id).eq('paminnelser', u.paminnelser).select('user_id');
      if (!tagen?.length) continue;
      const { subject, html } = fragemejl(fornamn, kvar, true);
      if (await sendViaGmail({ to: email, subject, html, kind: 'kundfragor_paminnelse' })) ut.skickade.push(u.user_id);
      else {
        await supabase.from('kundfrage_utskick').update({ paminnelser: u.paminnelser }).eq('user_id', u.user_id);
        ut.fel.push(`${u.user_id}: mejlet gick inte iväg`);
      }
    } catch (err) {
      ut.fel.push(`${u.user_id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return ut;
}
