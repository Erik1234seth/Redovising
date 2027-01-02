import type { SupabaseClient } from '@supabase/supabase-js';

/** Hela numret krävs. Ett inledande + hör till ett telefonnummer. */
export function soknummer(varde: unknown): string | null {
  if (typeof varde !== 'string' || varde.length > 40) return null;
  const nr = varde.replace(/\s/g, '');
  return /^(?:\d{2})?\d{6}[-+–]?\d{4}$/.test(nr) ? nr.replace(/[-+–]/, '') : null;
}

export interface Nummertraff {
  id: string;
  full_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
}

/** Supabase gör en grov filtrering utan hela personnumret i frågans URL.
 * Jämför sedan exakt på servern, även sekel när det finns på båda sidor.
 * Flera konton kan ha samma nummer. Lämna aldrig ut org_nr i svaret. */
export async function sokProfiler(db: SupabaseClient, varde: string): Promise<Nummertraff[]> {
  const nr = soknummer(varde);
  if (!nr) return [];
  const monster = '%' + nr.slice(-4).split('').join('%') + '%';
  const traffar: Nummertraff[] = [];
  for (let fran = 0; ; fran += 500) {
    const { data, error } = await db.from('profiles')
      .select('id, org_nr, full_name, company_name, email, phone')
      .like('org_nr', monster).order('id').range(fran, fran + 499);
    if (error) throw new Error('Kunde inte söka efter kunden.');
    for (const { org_nr, ...profil } of data ?? []) {
      const sparat = soknummer(org_nr);
      if (sparat && (sparat.endsWith(nr) || nr.endsWith(sparat))) traffar.push(profil);
    }
    if (!data || data.length < 500) return traffar;
  }
}
