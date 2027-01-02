import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizePhone } from '@/lib/sms/phone';
import { soknummer, sokProfiler } from '@/lib/nummersok';

/**
 * Slår upp en person från det agenten skickar: mejladress, telefonnummer,
 * person-/organisationsnummer, kundens user_id eller ett namn. Ger kontot (om det finns), person_key och
 * alla adresser och nummer personen känns igen på.
 */

export interface Personuppslag {
  /** Det ärenden och kön använder: kontots mejl i gemener, annars adressen eller numret. */
  personKey: string;
  userId: string | null;
  namn: string | null;
  emails: string[];
  phones: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const arUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

async function franProfil(supabase: SupabaseClient, userId: string): Promise<Personuppslag | null> {
  const { data: p } = await supabase.from('profiles').select('id, email, full_name, phone').eq('id', userId).maybeSingle();
  if (!p) return null;
  const { data: alias } = await supabase.from('person_aliases').select('alias_email').eq('user_id', userId);
  const emails = [...new Set([p.email, ...(alias ?? []).map((a) => a.alias_email)]
    .filter(Boolean).map((e) => String(e).trim().toLowerCase()))];
  const { data: sms } = await supabase.from('sms_messages').select('phone').eq('user_id', userId).limit(50);
  const phones = [...new Set([normalizePhone(p.phone), ...(sms ?? []).map((s) => normalizePhone(s.phone))]
    .filter((n): n is string => !!n))];
  return {
    personKey: String(p.email ?? '').trim().toLowerCase() || phones[0] || userId,
    userId,
    namn: (p.full_name as string | null) ?? null,
    emails,
    phones,
  };
}

export async function hittaPerson(supabase: SupabaseClient, person: unknown): Promise<Personuppslag> {
  const fraga = typeof person === 'string' ? person.trim() : '';
  if (!fraga) throw new Error('Ange mejladress, telefonnummer, personnummer, organisationsnummer, user_id eller namn.');

  if (UUID.test(fraga)) {
    const p = await franProfil(supabase, fraga);
    if (!p) throw new Error(`Ingen kund med user_id ${fraga}.`);
    return p;
  }

  if (fraga.includes('@')) {
    const e = fraga.toLowerCase();
    const { data: direkt } = await supabase.from('profiles').select('id').ilike('email', e).limit(1).maybeSingle();
    const { data: alias } = direkt ? { data: null } : await supabase
      .from('person_aliases').select('user_id').eq('alias_email', e).not('user_id', 'is', null).limit(1).maybeSingle();
    const userId = (direkt?.id ?? alias?.user_id) as string | undefined;
    if (userId) {
      const p = await franProfil(supabase, userId);
      if (p) return { ...p, emails: [...new Set([...p.emails, e])] };
    }
    // Lead eller okänd avsändare
    const { data: lead } = await supabase.from('contact_requests').select('name, phone').ilike('email', e)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const tel = normalizePhone(lead?.phone);
    return { personKey: e, userId: null, namn: (lead?.name as string | null) ?? null, emails: [e], phones: tel ? [tel] : [] };
  }

  // Telefon och personnummer kan båda ha tio siffror. Med uttryckligt
  // prefix får en utebliven träff aldrig bli en ny telefonkontakt.
  const prefix = /^(?:orgnr|organisationsnummer|personnummer|pnr)\s*:\s*/i;
  const uttryckligt = prefix.test(fraga);
  const nr = soknummer(fraga.replace(prefix, ''));
  if (uttryckligt && !nr) throw new Error('Ange hela person- eller organisationsnumret med 10 eller 12 siffror.');
  if (nr) {
    const traffar = await sokProfiler(supabase, nr);
    if (traffar.length > 1) {
      throw new Error(`Flera konton har samma nummer. Ange mejladress eller user_id: ${traffar.map((t) => t.email || t.id).join(', ')}.`);
    }
    if (traffar.length === 1) {
      const p = await franProfil(supabase, traffar[0].id);
      if (p) return p;
      throw new Error('Det gick inte att läsa kundkontot.');
    }
    if (uttryckligt || !/^(?:0|46)/.test(nr)) throw new Error('Ingen kund med det person- eller organisationsnumret.');
  }

  const tel = normalizePhone(fraga);
  if (tel && /\d{6,}/.test(fraga.replace(/\D/g, ''))) {
    const { data: sms } = await supabase.from('sms_messages').select('user_id').eq('phone', tel).not('user_id', 'is', null).limit(1).maybeSingle();
    let userId = (sms?.user_id as string | undefined) ?? null;
    if (!userId) {
      const { data: profiler } = await supabase.from('profiles').select('id, phone').not('phone', 'is', null);
      userId = ((profiler ?? []).find((p) => normalizePhone(p.phone) === tel)?.id as string | undefined) ?? null;
    }
    if (userId) {
      const p = await franProfil(supabase, userId);
      if (p) return { ...p, phones: [...new Set([...p.phones, tel])] };
    }
    const { data: lead } = await supabase.from('contact_requests').select('name, email').eq('phone', tel)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const e = (lead?.email as string | undefined)?.trim().toLowerCase();
    return { personKey: e || tel, userId: null, namn: (lead?.name as string | null) ?? null, emails: e ? [e] : [], phones: [tel] };
  }

  // Namn eller företagsnamn
  const monster = `%${fraga.replace(/[%_,()]/g, ' ')}%`;
  const { data: traffar } = await supabase.from('profiles').select('id, full_name, company_name, email')
    .or(`full_name.ilike.${monster},company_name.ilike.${monster}`).limit(5);
  if (!traffar?.length) throw new Error(`Hittade ingen kund som heter "${fraga}". Sök med sql_las om du behöver.`);
  if (traffar.length > 1) {
    throw new Error(`Flera kunder matchar "${fraga}": ${traffar.map((t) => `${t.full_name ?? t.company_name} (${t.email}, ${t.id})`).join('; ')}. Ange mejladress eller user_id.`);
  }
  return (await franProfil(supabase, traffar[0].id as string))!;
}
