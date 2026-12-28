import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { svenskDag } from '@/lib/dagskassa';
import { laggInAvgift, transaktionsId } from './bokfor';

/**
 * Hämtar betalda fakturor och återbetalningar från Stripe och lägger in dem
 * hos kunderna. Nattjobbet läser om de senaste veckorna varje gång: det som
 * redan är inlagt hoppas över, och en natt som missats tas igen. Misslyckade
 * dragningar har inte statusen paid och kommer aldrig med.
 */

const dag = (sekunder: number) => svenskDag(new Date(sekunder * 1000));
const kr = (ore: number) => Math.round(ore) / 100;

export interface Stripesynk { nya: number; okanda: string[]; fel: string[] }

export async function synkaStripe(
  supabase: SupabaseClient, stripe: Pick<Stripe, 'invoices' | 'refunds' | 'invoicePayments'>, fran: Date,
): Promise<Stripesynk> {
  const ut: Stripesynk = { nya: 0, okanda: [], fel: [] };
  const created = { gte: Math.floor(fran.getTime() / 1000) };
  const { data: profiler, error } = await supabase.from('profiles').select('id, email, stripe_customer_id').limit(10000);
  if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`);
  const kundFor = (id: string | null, mejl: string | null) =>
    (profiler.find((p) => id && p.stripe_customer_id === id) ?? profiler.find((p) => mejl && p.email?.toLowerCase() === mejl.toLowerCase()))?.id as string | undefined;
  const forsok = async (vad: string, gor: () => Promise<boolean>) => {
    try { if (await gor()) ut.nya++; } catch (err) { ut.fel.push(`${vad}: ${err instanceof Error ? err.message : String(err)}`); }
  };

  for await (const f of stripe.invoices.list({ status: 'paid', created, limit: 100 })) {
    if (!(f.total > 0) || f.currency !== 'sek') continue;
    const stripeKund = typeof f.customer === 'string' ? f.customer : f.customer?.id ?? null;
    const userId = kundFor(stripeKund, f.customer_email);
    if (!userId) {
      ut.okanda.push(f.id!);
      await arendeOmOkand(supabase, stripeKund ?? f.id!, f);
      continue;
    }
    const nr = f.number ?? f.id!;
    await forsok(nr, () => laggInAvgift(supabase, {
      nyckel: `stripe:${f.id}`, userId, fakturanummer: nr, fakturadatum: dag(f.created),
      forfallodatum: f.due_date ? dag(f.due_date) : null, betaldatum: dag(f.status_transitions.paid_at ?? f.created),
      belopp: kr(f.total), moms: kr((f.total_taxes ?? []).reduce((s, m) => s + m.amount, 0)),
      pdf: async () => {
        const res = f.invoice_pdf ? await fetch(f.invoice_pdf) : null;
        if (!res?.ok) throw new Error(`Stripes PDF gick inte att hämta (${res?.status ?? 'saknas'})`);
        return Buffer.from(await res.arrayBuffer());
      },
    }));
  }

  for await (const r of stripe.refunds.list({ created, limit: 100 })) {
    if (r.status !== 'succeeded' || r.currency !== 'sek' || !r.payment_intent) continue;
    await forsok(r.id, async () => {
      const pi = typeof r.payment_intent === 'string' ? r.payment_intent : r.payment_intent!.id;
      const betalning = (await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: pi }, limit: 1 })).data[0];
      const fakturaId = typeof betalning?.invoice === 'string' ? betalning.invoice : betalning?.invoice?.id;
      if (!fakturaId) return false;
      const { data: t, error: tFel } = await supabase.from('transaktioner').select('user_id, belopp, moms, uppgifter').eq('id', transaktionsId(`stripe:${fakturaId}`)).maybeSingle();
      if (tFel) throw new Error(tFel.message);
      if (!t) return false; // avgiften är inte inlagd hos någon kund, så det finns inget att ta tillbaka
      const belopp = kr(r.amount);
      return laggInAvgift(supabase, {
        nyckel: `stripe:${r.id}`, userId: t.user_id, fakturanummer: String(t.uppgifter?.fakturanummer ?? ''), fakturadatum: dag(r.created), forfallodatum: null, betaldatum: dag(r.created),
        belopp, moms: Math.round((belopp * Number(t.moms ?? 0) / Number(t.belopp)) * 100) / 100,
        pdf: async () => { throw new Error('En återbetalning använder fakturans underlag'); }, aterbetalningAv: `stripe:${fakturaId}`,
      });
    });
  }
  return ut;
}

/** Ett ärende per Stripe-kund som inte finns hos oss. Stängs det kommer det inte tillbaka. */
async function arendeOmOkand(supabase: SupabaseClient, ref: string, f: Stripe.Invoice) {
  const { error } = await supabase.from('arenden').upsert({
    titel: 'Betalning i Stripe utan kund hos oss', kalla: 'manuell', kalla_ref: `avgift:${ref}`,
    beskrivning: `${f.customer_name || f.customer_email || ref} betalar i Stripe men finns inte som kund hos oss. Avgiften bokförs inte. Kontrollera om prenumerationen ska avslutas.`,
    person_namn: f.customer_name ?? null, person_key: f.customer_email?.toLowerCase() ?? null, datum: svenskDag(new Date()),
  }, { onConflict: 'kalla,kalla_ref,titel', ignoreDuplicates: true });
  if (error) console.error('[avgift] ärendet kunde inte sparas:', error.message);
}
