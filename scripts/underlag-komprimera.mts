/**
 * Engångskörning 2026-11-29: gör befintliga underlag kompakta och ger dem
 * beskrivande namn, som nya underlag får när de kommer in och körs i Flöde.
 *
 *   npx -y tsx --env-file=.env.local scripts/underlag-komprimera.mts --prova   räknar, skriver inget
 *   npx -y tsx --env-file=.env.local scripts/underlag-komprimera.mts           gör det
 *
 * Komprimeringen (@/lib/underlag/komprimera) sparar originalet under
 * original/ innan den kompakta filen skrivs, och tar bara underlag som inte
 * prövats (komprimerad_at är null) — skriptet går att köra om.
 *
 * Namnen tas ur Flödes senaste svar för varje fil, utan nya AI-anrop. Bara
 * underlag som saknar namn får ett.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { komprimeraUnderlag, type Underlagsfil } from '../src/lib/underlag/komprimera';
import { reservtitel, underlagsnamn } from '../src/lib/underlag/namn';

const prova = process.argv.includes('--prova');
/** --bara <id>: bara det underlaget, och inga namn. För att pröva på en fil först. */
const bara = process.argv.includes('--bara') ? process.argv[process.argv.indexOf('--bara') + 1] : null;
const supabase: SupabaseClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const SAMTIDIGA = 4;

async function allaSidor<T>(hamta: (fran: number, till: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const ut: T[] = [];
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await hamta(fran, fran + 999);
    if (error) throw new Error(error.message);
    ut.push(...(data ?? []));
    if ((data ?? []).length < 1000) return ut;
  }
}

async function komprimera() {
  const rader = await allaSidor<Underlagsfil>((fran, till) => supabase.from('bokforing_underlag')
    .select('id, file_name, file_path, mime_type').is('komprimerad_at', null).match(bara ? { id: bara } : {}).order('created_at').range(fran, till));
  console.log(`${rader.length} underlag att pröva${prova ? ' (provkörning, inget skrivs)' : ''}`);
  const summa: Record<string, number> = {};
  let i = 0;
  const arbetare = async () => {
    while (i < rader.length) {
      const nr = ++i;
      const u = rader[nr - 1];
      const vad = await komprimeraUnderlag(supabase, u, { prova });
      const slag = /^\d|^bilden|^skulle/.test(vad) ? 'gjord kompakt' : vad.replace(/:.*$/, '').trim();
      summa[slag] = (summa[slag] ?? 0) + 1;
      console.log(`[${nr}/${rader.length}] ${u.file_name}: ${vad}`);
    }
  };
  await Promise.all(Array.from({ length: SAMTIDIGA }, arbetare));
  console.log('\nKomprimering:', summa);
}

interface Rad { korning: string; filer: { fil: string; underlagId: string }[] | null; resultat: { filer?: { fil: string; underlagId: string; titel?: string; vad?: string; delAv?: string; transaktioner?: { datum: string | null; motpart?: string; belopp?: number; valuta?: string }[] }[] } | null }

async function namnge() {
  const utanNamn = new Set((await allaSidor<{ id: string }>((fran, till) => supabase.from('bokforing_underlag').select('id').is('namn', null).range(fran, till))).map((r) => r.id));
  // Nyast först: filens senaste svar vinner
  const rader = await allaSidor<Rad>((fran, till) => supabase.from('kontering_prov').select('korning, filer, resultat')
    .is('jamfor_med', null).eq('status', 'klar').order('created_at', { ascending: false }).range(fran, till));
  const namn = new Map<string, string>();
  const sidor: { id: string; huvud: string }[] = [];
  const sedda = new Set<string>();
  for (const r of rader) {
    const perFil = new Map((r.filer ?? []).map((f) => [f.fil.toUpperCase(), f.underlagId]));
    for (const f of r.resultat?.filer ?? []) {
      if (sedda.has(f.underlagId)) continue;
      sedda.add(f.underlagId);
      if (!utanNamn.has(f.underlagId)) continue;
      if (f.delAv) { const huvud = perFil.get(f.delAv.toUpperCase()); if (huvud) sidor.push({ id: f.underlagId, huvud }); continue; }
      const tx = f.transaktioner ?? [];
      const n = underlagsnamn(f.titel || reservtitel(tx, f.vad ?? ''), tx.map((t) => t.datum));
      if (n) namn.set(f.underlagId, n);
    }
  }
  for (const s of sidor) { const h = namn.get(s.huvud); if (h) namn.set(s.id, `${h} (forts.)`); }
  console.log(`\n${namn.size} underlag får namn${prova ? ' (provkörning, inget skrivs)' : ''}. Exempel:`);
  for (const n of [...namn.values()].slice(0, 25)) console.log(`  ${n}`);
  if (prova) return;
  let fel = 0;
  for (const [id, n] of namn) {
    const { error } = await supabase.from('bokforing_underlag').update({ namn: n }).eq('id', id).is('namn', null);
    if (error) { fel++; console.error(`  ${id}: ${error.message}`); }
  }
  console.log(`Namn sparade: ${namn.size - fel}, fel: ${fel}`);
}

if (!bara) await namnge();
await komprimera();
