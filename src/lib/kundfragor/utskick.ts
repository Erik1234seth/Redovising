import type { SupabaseClient } from '@supabase/supabase-js';
import { sendViaGmail } from '@/lib/emails/send-via-gmail';
import { SIGNATURE_HTML } from '@/lib/emails/signature';
import { svenskDag } from '@/lib/dagskassa';
import { LANK_DAGAR, personligLank } from './lank';
import { rensaInaktuella, utskicksrad } from './skriv';
import { kundensFragor } from './svar';
import type { KundensFraga } from './typer';

/**
 * Mejlen om frågorna: ett när byrån trycker Skicka i Flöde, och påminnelser
 * efter tre och sju dagar om något är obesvarat. Frågorna står inte i mejlet,
 * bara en knapp med kundens personliga länk till sidan där de besvaras (./lank).
 */

/** Dagar efter utskicket som påminnelserna går. Sedan får byrån ta det. */
export const PAMINN_EFTER = [3, 7];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";

/**
 * Tabeller och inbäddade stilar, för att se likadant ut i Gmail, Outlook och
 * mobilen. Inga bilder: de blockeras ofta och drar upp spampoängen.
 */
export function mejlmall({ rubrik, fornamn, text, knapp, lank, fot }: { rubrik: string; fornamn: string | null; text: string; knapp: string; lank: string; fot: string }): string {
  const stycke = (text: string, marginal = 16) => `<p style="margin:0 0 ${marginal}px 0; font-size:16px; line-height:1.6; color:#33475c;">${text}</p>`;
  return `<!DOCTYPE html>
<html lang="sv"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0; padding:0; background-color:#eef2f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f7" style="background-color:#eef2f7; font-family:${FONT};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px; text-align:left;">
<tr><td bgcolor="#0a233d" style="background-color:#0a233d; border-radius:14px 14px 0 0; padding:20px 28px; font-size:20px; font-weight:800; letter-spacing:-0.8px; color:#ffffff;">Enkla Bokslut</td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff; border-radius:0 0 14px 14px; padding:32px 28px 30px 28px;">
<h1 style="margin:0 0 18px 0; font-size:26px; line-height:1.25; font-weight:800; letter-spacing:-0.5px; color:#0a233d;">${rubrik}</h1>
${stycke(`Hej${fornamn ? ` ${esc(fornamn)}` : ''}!`, 8)}
${stycke(text, 26)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#0a233d" style="background-color:#0a233d; border-radius:10px;">
<a href="${esc(lank)}" style="display:block; padding:16px 24px; font-size:17px; font-weight:700; color:#ffffff; text-decoration:none;">${knapp}</a>
</td></tr></table>
<p style="margin:16px 0 0 0; font-size:14px; line-height:1.6; color:#5a6b7d;">${fot}</p>
<div style="margin-top:28px; border-top:1px solid #dfe6ee; padding-top:4px;">${SIGNATURE_HTML}</div>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export function fragemejl(fornamn: string | null, antal: number, paminnelse: boolean, lank: string): { subject: string; html: string } {
  const en = antal === 1;
  const fragor = en ? 'en fråga' : `${antal} frågor`;
  const stor = en ? 'En fråga' : fragor;
  const rubrik = paminnelse ? `${stor} väntar på svar` : `${stor} om din bokföring`;
  const rad = paminnelse
    ? `Vi behöver fortfarande svar på ${fragor} för att kunna bokföra dina kvitton och fakturor.`
    : `Vi har gått igenom dina kvitton och fakturor och behöver veta lite mer för att bokföra rätt.`;
  return {
    subject: paminnelse ? `Påminnelse: ${fragor} om din bokföring` : rubrik,
    html: mejlmall({
      rubrik, fornamn, lank,
      text: `${rad} Du ser underlaget bredvid ${en ? 'frågan' : 'varje fråga'} och svarar oftast med ett tryck.`,
      knapp: en ? 'Svara på frågan' : 'Svara på frågorna',
      fot: `Du behöver inte logga in. Länken är personlig och gäller i ${LANK_DAGAR} dagar, så skicka den inte vidare. Du hittar också frågorna på app.enklabokslut.se. Är det något du inte vet trycker du på "Jag vet inte", så löser vi det.`,
    }),
  };
}

/** Kundens adress och förnamn. */
export async function mottagare(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.from('profiles').select('email, full_name').eq('id', userId).maybeSingle();
  if (error) throw new Error(`Kunde inte läsa kunden: ${error.message}`);
  const email = data?.email?.trim();
  if (!email) throw new Error('Kunden saknar mejladress.');
  return { email: email as string, fornamn: (data?.full_name as string | null)?.trim().split(/\s+/)[0] || null };
}

/** Mejlet och sidan precis som kunden får dem när byrån trycker Skicka. Inget skickas. */
export async function forhandsvisa(supabase: SupabaseClient, userId: string): Promise<{ mejl: { till: string; subject: string; html: string }; fragor: KundensFraga[] }> {
  const { email, fornamn } = await mottagare(supabase, userId);
  const fragor = await kundensFragor(supabase, userId, { forslag: true });
  return { mejl: { till: email, ...fragemejl(fornamn, fragor.filter((f) => !f.svar).length, false, '#') }, fragor };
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
  const { subject, html } = fragemejl(fornamn, count ?? tagna.length, false, personligLank(userId));
  if (!(await sendViaGmail({ to: email, subject, html, kind: 'kundfragor' }))) {
    await supabase.from('kundfragor').update({ status: 'forslag', skickad_at: null }).in('id', tagna.map((t) => t.id)).eq('status', 'skickad');
    throw new Error('Mejlet kunde inte skickas. Frågorna ligger kvar, försök igen om en stund.');
  }
  await utskicksrad(supabase, userId);
  await supabase.from('kundfrage_utskick').update({ skickad_at: nu, till_email: email, paminnelser: 0, paminnelse_at: null }).eq('user_id', userId);
  return { antal: tagna.length, till: email };
}

/** Hela dygn sedan tidpunkten, i svensk tid. */
export const dagarSedan = (iso: string) => Math.round((Date.parse(svenskDag(new Date())) - Date.parse(svenskDag(new Date(iso)))) / 86_400_000);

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
      const { subject, html } = fragemejl(fornamn, kvar, true, personligLank(u.user_id));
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
