import { createServerClient } from '@/lib/supabase-server';
import { startaFlode } from './starta-flode';
import { flode, kund, kundoversikt, meddelanden, mejl, oppnaUnderlag, sokKunskap, sqlLas, type SvarMedBilder } from './lasa';
import {
  anteckna, arende, foreslaUnderlagsandring, markeraNyInfoVerktyg, skrivMejl, skrivSms, sqlSkriv, taBortAnteckning, type Ctx,
} from './skriva';

/** Kör AI-medarbetarens verktyg (definitionerna ligger i ./definitioner). */

const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

export type { SvarMedBilder };

/** Kör ett verktygsanrop och svarar med det som går tillbaka till agenten (text, eller text och bilder). Kastar vid fel. */
export async function korVerktyg(namn: string, indata: unknown, ctx: Ctx): Promise<string | SvarMedBilder> {
  const supabase = createServerClient();
  const in_ = (indata && typeof indata === 'object' ? indata : {}) as Record<string, unknown>;
  switch (namn) {
    case 'sql_las': return json(await sqlLas(supabase, in_.fraga));
    case 'sql_skriv': return sqlSkriv(supabase, in_);
    case 'kund': return json(await kund(supabase, in_.person));
    case 'meddelanden': return json(await meddelanden(supabase, in_.person, in_.antal));
    case 'mejl': return json(await mejl(supabase, in_.gmail_message_id));
    case 'oppna_underlag': return oppnaUnderlag(supabase, in_.underlag_id);
    case 'flode': return json(await flode(supabase, in_.person));
    case 'starta_flode': return json(await startaFlode(supabase, ctx, in_));
    case 'kundoversikt': return json(await kundoversikt(supabase));
    case 'sok_kunskap': return sokKunskap(supabase, in_.fraga);
    case 'arende': return arende(supabase, ctx, in_);
    case 'anteckna': return anteckna(supabase, in_);
    case 'ta_bort_anteckning': return taBortAnteckning(supabase, in_);
    case 'markera_ny_info': return markeraNyInfoVerktyg(supabase, in_);
    case 'skriv_mejl': return skrivMejl(supabase, ctx, in_);
    case 'skriv_sms': return skrivSms(supabase, ctx, in_);
    case 'foresla_underlagsandring': return foreslaUnderlagsandring(supabase, ctx, in_);
    default: throw new Error(`Okänt verktyg: ${namn}`);
  }
}
