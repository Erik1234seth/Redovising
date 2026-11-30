import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Vilket mejl ett svar ska läggas på, så att det når kunden.
 *
 * Gmail svarar alltid till avsändaren av mejlet man svarar på. Är det vårt
 * eget utgående mejl hamnar svaret hos oss själva. Då används kundens senaste
 * mejl i samma tråd i stället, och finns inget sådant (kunden har aldrig
 * svarat) blir det ett nytt mejl till kunden: null.
 *
 * Mejl som inte finns i mejlarkivet lämnas som de är, eftersom vi inte vet
 * vem som skickade dem.
 */
export async function mejlAttSvaraPa(supabase: SupabaseClient, messageId: string, till: string): Promise<string | null> {
  const { data: m } = await supabase.from('mail_messages').select('gmail_message_id, gmail_thread_id, direction')
    .eq('gmail_message_id', messageId).maybeSingle();
  if (!m || m.direction === 'in') return messageId;
  if (!m.gmail_thread_id) return null;

  const { data: kundens } = await supabase.from('mail_messages').select('gmail_message_id')
    .eq('gmail_thread_id', m.gmail_thread_id).eq('direction', 'in').ilike('from_email', till.trim())
    .order('sent_at', { ascending: false }).limit(1).maybeSingle();
  return (kundens?.gmail_message_id as string | undefined) ?? null;
}
