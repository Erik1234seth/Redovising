import type { SupabaseClient } from '@supabase/supabase-js';
import { gorAttLasa } from './filer';

/**
 * Kundernas filer i chatten med medarbetaren: listan under plusknappen,
 * uppgifterna i förhandsvisningen och länkarna i svaren. En länk till en fil
 * skrivs [namn](underlag:<id>), se instruktioner.md.
 */

export interface Kundfil {
  id: string;
  /** Namnet från Flöde, annars kundens filnamn. */
  namn: string;
  fil_namn: string;
  mime: string | null;
  kund: string | null;
  kund_email: string | null;
  inkom: string;
  ovrigt: boolean;
  /** Om medarbetaren kan läsa filtypen (gorOmFil i ./filer). */
  lasbar: boolean;
}

export interface Filkund { id: string; namn: string; email: string | null }

const KOLUMNER = 'id, user_id, namn, file_name, mime_type, sender_email, sortering, created_at';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MAX_FILER = 500;

/** Alla med konto, i bokstavsordning. */
export async function filkunder(supabase: SupabaseClient): Promise<Filkund[]> {
  const { data, error } = await supabase.from('profiles').select('id, full_name, company_name, email');
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((p) => ({ id: p.id as string, namn: (p.full_name || p.company_name || p.email || 'Utan namn') as string, email: (p.email as string | null) ?? null }))
    .sort((a, b) => a.namn.localeCompare(b.namn, 'sv'));
}

/**
 * Filerna nyast först: en viss fil, en kunds filer eller alla kunders. Zip och
 * sparade mejl är inte med, eftersom innehållet i dem ligger som egna filer.
 */
export async function kundfiler(
  supabase: SupabaseClient,
  { id, kund, sok, antal = MAX_FILER }: { id?: string; kund?: string; sok?: string; antal?: number },
): Promise<Kundfil[]> {
  let fraga = supabase.from('bokforing_underlag').select(KOLUMNER);
  if (id) {
    fraga = fraga.eq('id', id);
  } else {
    fraga = fraga.or('source.is.null,source.neq.appdata').not('file_name', 'ilike', '%.zip').not('file_name', 'ilike', '%.eml');
    if (kund) fraga = fraga.eq('user_id', kund);
    // Tecken som betyder något i PostgREST-filtret blir jokertecken
    const s = sok?.replace(/[%_,()"\\*]/g, ' ').trim();
    if (s) fraga = fraga.or(`namn.ilike."%${s}%",file_name.ilike."%${s}%"`);
  }
  const { data, error } = await fraga.order('created_at', { ascending: false }).limit(Math.min(antal, MAX_FILER));
  if (error) throw new Error(error.message);

  const ids = [...new Set((data ?? []).map((u) => u.user_id as string | null).filter((x): x is string => !!x))];
  const { data: profiler } = ids.length
    ? await supabase.from('profiles').select('id, full_name, company_name, email').in('id', ids)
    : { data: [] };
  const agare = new Map((profiler ?? []).map((p) => [p.id as string, p]));

  return (data ?? []).map((u) => {
    const p = agare.get(u.user_id as string);
    return {
      id: u.id as string,
      namn: (u.namn || u.file_name) as string,
      fil_namn: u.file_name as string,
      mime: (u.mime_type as string | null) ?? null,
      kund: ((p?.full_name || p?.company_name || p?.email || u.sender_email) as string | null) ?? null,
      kund_email: ((p?.email || u.sender_email) as string | null) ?? null,
      inkom: u.created_at as string,
      ovrigt: u.sortering === 'ovrigt',
      lasbar: gorAttLasa(u.file_name as string, (u.mime_type as string | null) ?? ''),
    };
  });
}

/**
 * Nämner medarbetaren ett underlag med bara dess id blir det en länk med
 * filens namn. Id:n som redan är länkar, eller som hör till något annat än
 * ett underlag, står kvar som de är.
 */
export async function lankaUnderlag(supabase: SupabaseClient, texter: string[]): Promise<string[]> {
  const monster = () => new RegExp(`(underlag:)?\`?(${UUID})\`?`, 'gi');
  const ids = new Set<string>();
  for (const t of texter) for (const m of t.matchAll(monster())) if (!m[1]) ids.add(m[2].toLowerCase());
  if (!ids.size) return texter;
  const { data } = await supabase.from('bokforing_underlag').select('id, namn, file_name').in('id', [...ids].slice(0, 200));
  const namn = new Map((data ?? []).map((u) => [u.id as string, String(u.namn || u.file_name).replace(/[[\]]/g, ' ')]));
  return texter.map((t) => t.replace(monster(), (hela, lank: string | undefined, id: string) => {
    const n = lank ? undefined : namn.get(id.toLowerCase());
    return n ? `[${n}](underlag:${id.toLowerCase()})` : hela;
  }));
}
