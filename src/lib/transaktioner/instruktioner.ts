import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Byråns kontext (`flodes_instruktioner`): fakta om en kund eller ett underlag,
 * skrivna av byrån som anteckningar i Flöde (på en transaktion, eller om kunden
 * under Anteckningar), eller kundens svar i appen — "köparen är ett tyskt
 * företag, VAT DE123…", "hyran är till 30 % privat". Den följer med till Flöde och
 * Kundsvar och väger tyngst av det som sägs om kunden.
 *
 * Regler som gäller alla kunder skrivs inte här utan i regelverket.
 */

export const INSTRUKTION_STEG = ['komplettera', 'dublett', 'tillrackligt', 'skriv-mejl', 'konteras'] as const;
export type InstruktionSteg = typeof INSTRUKTION_STEG[number];
export type Omfang = 'transaktion' | 'underlag' | 'kund' | 'alla';

export interface Instruktion {
  id: string;
  typ: 'kontext' | 'regel';
  omfang: Omfang;
  steg: InstruktionSteg;
  user_id: string | null;
  underlag_id: string | null;
  transaktion_id: string | null;
  namn: string | null;
  galler: string | null;
  text: string;
  created_at: string;
}

export const KOLUMNER = 'id, typ, omfang, steg, user_id, underlag_id, transaktion_id, namn, galler, text, created_at';

/**
 * Instruktionerna som kan gälla kundens eller underlagens transaktioner.
 * Vilka som gäller en viss transaktion avgör `kontextFor`.
 */
export async function hamtaInstruktioner(
  supabase: SupabaseClient,
  { userId, underlagIds = [] }: { userId: string | null; underlagIds?: string[] },
): Promise<Instruktion[]> {
  // Underlagen frågas efter i omgångar — hundratals id i en fråga blir en för lång adress
  const fragor = [
    supabase.from('flodes_instruktioner').select(KOLUMNER).or(['omfang.eq.alla', userId ? `user_id.eq.${userId}` : ''].filter(Boolean).join(',')),
  ];
  for (let i = 0; i < underlagIds.length; i += 100) {
    fragor.push(supabase.from('flodes_instruktioner').select(KOLUMNER).in('underlag_id', underlagIds.slice(i, i + 100)));
  }
  const svar = await Promise.all(fragor);
  const fel = svar.find((s) => s.error)?.error;
  if (fel) throw new Error(`Kunde inte läsa byråns instruktioner: ${fel.message}`);
  const perId = new Map<string, Instruktion>();
  for (const s of svar) for (const i of (s.data ?? []) as unknown as Instruktion[]) perId.set(i.id, i);
  return [...perId.values()].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

const galler = (i: Instruktion, t: { id: string; underlag_id: string | null; user_id?: string | null }) =>
  i.omfang === 'alla'
  || (i.omfang === 'kund' && (!t.user_id || i.user_id === t.user_id))
  || (i.omfang === 'underlag' && i.underlag_id === t.underlag_id)
  || (i.omfang === 'transaktion' && i.transaktion_id === t.id);

const OMFANG_TEXT: Record<Omfang, string> = {
  transaktion: 'den här transaktionen',
  underlag: 'hela underlaget',
  kund: 'kunden',
  alla: 'alla kunder',
};

/** Kontexterna som gäller transaktionen, som ett textblock. Tom när inga finns. */
export function kontextFor(lista: Instruktion[], t: { id: string; underlag_id: string | null; user_id?: string | null }): string {
  const rader = lista.filter((i) => i.typ === 'kontext' && galler(i, t))
    .map((i) => `- (gäller ${OMFANG_TEXT[i.omfang]}) ${i.text}`);
  return rader.length ? `BYRÅNS KONTEXT (väger tyngre än underlaget och historiken — följ den):\n${rader.join('\n')}` : '';
}
