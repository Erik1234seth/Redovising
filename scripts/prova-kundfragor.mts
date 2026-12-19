/**
 * Visar vilka frågor AI:n skulle skriva till en kund (@/lib/kundfragor). Sparar
 * och skickar inget.
 *
 *     npx -y tsx --env-file=.env.local scripts/prova-kundfragor.mts <kundens id> [från datum]
 */
import { createClient } from '@supabase/supabase-js';
import { provaFragor } from '../src/lib/kundfragor/skriv';

const [userId, fran = '2026-01-01'] = process.argv.slice(2);
if (!userId) throw new Error('Ange kundens id');
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const { rader, fragor } = await provaFragor(sb, userId, fran);
const perId = new Map(rader.map((r) => [r.id, r]));
console.log(`${rader.length} köp, ${fragor.filter((f) => f.status === 'forslag').length} frågor`);
for (const f of fragor) {
  console.log(`\n${f.status === 'hoppad' ? 'HOPPAD' : `[${f.typ}${f.generell ? ', generell' : ''}] ${f.fraga}`}`);
  if (f.forklaring) console.log(`  (${f.forklaring})`);
  for (const a of f.alternativ) console.log(`  ○ ${a.text}${a.folj ? `  → ${a.folj}` : ''}`);
  console.log(`  byrån: ${f.bakgrund}`);
  for (const id of f.transaktion_ids) { const t = perId.get(id)!; console.log(`  · ${t.datum} ${t.motpart ?? t.beskrivning} ${t.belopp} — ${t.tillrackligt?.saknas?.map((s) => s.vad).join('; ') || t.osaker.slice(0, 110)}`); }
}
