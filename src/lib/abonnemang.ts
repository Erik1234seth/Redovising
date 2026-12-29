import type { SupabaseClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { INTERNAL_NOTICE_TO } from '@/lib/email-log';

/**
 * Har kunden haft ett abonnemang förut? Då är det ett byte, och varken
 * välkomstmejlet eller "Ny prenumerant" ska gå ut. Anropas innan det nya sparas.
 */
export async function harHaftAbonnemang(supabase: SupabaseClient, email: string): Promise<boolean> {
  const { count } = await supabase
    .from('subscriptions')
    .select('id', { count: 'exact', head: true })
    .eq('email', email);
  return (count ?? 0) > 0;
}

/** Årsabonnemanget slutar gälla när kunden går över till månad. Raden ligger kvar som historik. */
export async function avslutaArsabonnemang(supabase: SupabaseClient, userId: string) {
  await supabase
    .from('subscriptions')
    .update({ status: 'canceled' })
    .eq('stripe_subscription_id', `yearly_${userId}`);
}

/** Notisen till oss när en kund byter upplägg, så att det inte ser ut som ett nytt konto. */
export async function meddelaByte(params: { email: string; name?: string | null; planLabel: string }) {
  const { email, name, planLabel } = params;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  try {
    await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: 'Enkla Bokslut <noreply@enklabokslut.se>',
      to: INTERNAL_NOTICE_TO,
      subject: `Bytt abonnemang – ${name || email}`,
      html: `
        <h2>En befintlig kund har bytt abonnemang</h2>
        <p>Det är samma konto som förut. Kunden har inte fått något välkomstmejl.</p>
        <p><strong>Namn:</strong> ${esc(name || '—')}</p>
        <p><strong>Email:</strong> ${esc(email)}</p>
        <p><strong>Nytt abonnemang:</strong> ${esc(planLabel)}</p>
      `,
    });
  } catch (err) {
    console.error('[abonnemang] notisen om bytet misslyckades:', err instanceof Error ? err.message : err);
  }
}
