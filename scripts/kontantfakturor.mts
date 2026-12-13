/**
 * Engångsfix 2026-12-13: kontantmetodens fakturor som bokförts på
 * fakturadatumet innan regeln i src/lib/kontering/kontantfaktura.ts fanns.
 *
 *     npm run kontantfakturor            visar vad som skulle hända, ändrar inget
 *     npm run kontantfakturor -- --kor   gör det
 *
 * Varje bokförd faktura jämförs med vad regeln ger nu. Avviker den tas
 * verifikationen bort (ersattVerifikationer — utom när perioden är inlämnad,
 * då ligger den kvar och konteringen får en flagga) och bokförs om enligt
 * regeln: på betaldagen, eller inte alls förrän betalningen syns.
 */
import { createClient } from '@supabase/supabase-js';
import { TRANSAKTION_KOLUMNER, planeradeVerifikationer, type ValdKontering } from '../src/lib/kontering/kontera';
import { bokforForfallna, slutligKontering } from '../src/lib/kontering/preliminar';
import { ersattVerifikationer } from '../src/lib/kontering/ersatt';
import { idag, kandaBetaldagar, kontantfaktura } from '../src/lib/kontering/kontantfaktura';
import { tolkaBetalsatt } from '../src/lib/kontering/betalsatt';

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const kor = process.argv.includes('--kor');
const dag = idag();

const perioder = (datum: string) => {
  const ar = datum.slice(0, 4);
  const m = Number(datum.slice(5, 7));
  return { moms: [`${ar}-${String(m).padStart(2, '0')}`, `${ar}-K${Math.ceil(m / 3)}`, ar], ne: ar };
};

const { data: kunder, error } = await sb.from('profiles').select('id, company_name, full_name, email, har_foretagskonto').eq('redovisningsmetod', 'kontantmetoden');
if (error) throw error;

let totalt = { andras: 0, vantar: 0, flyttas: 0, inlamnade: 0, lika: 0 };
for (const kund of kunder ?? []) {
  const { data: trans } = await sb.from('transaktioner').select(`${TRANSAKTION_KOLUMNER}, byrans_kontering, dublett_av, dublett_orsak`)
    .eq('user_id', kund.id).is('dublett_av', null).is('dublett_orsak', null).ilike('uppgifter->>dokumenttyp', '%faktura%');
  const fakturor = (trans ?? []).filter((t) => kontantfaktura(t as never, 'kontantmetoden', (t.byrans_kontering as ValdKontering | null)?.motkonto));
  if (!fakturor.length) continue;
  const ids = fakturor.map((t) => t.id);
  const [{ data: verif }, { data: konteringar }, { data: inl }] = await Promise.all([
    sb.from('verifikationer').select('transaktion_id, datum, betalning, kalla').in('transaktion_id', ids),
    sb.from('konteringar').select('transaktion_id, konto, motkonto, momssats, momsdelar, omvand, omdome').in('transaktion_id', ids),
    sb.from('inlamningar').select('typ, period').eq('profile_id', kund.id),
  ]);
  const inlamnad = new Set((inl ?? []).map((r) => `${r.typ}:${r.period}`));
  const arInlamnad = (d: string) => perioder(d).moms.some((m) => inlamnad.has(`moms:${m}`)) || inlamnad.has(`ne:${perioder(d).ne}`);
  const betaldagar = await kandaBetaldagar(sb, fakturor as never);
  const betalsatt = tolkaBetalsatt(kund.har_foretagskonto ?? null);

  const andras: string[] = [];
  const rader: string[] = [];
  for (const t of fakturor) {
    const bokforda = (verif ?? []).filter((v) => v.transaktion_id === t.id && v.kalla === 'ai');
    if (!bokforda.length || !betalsatt) continue;
    const slutlig = slutligKontering(t.byrans_kontering as ValdKontering | null, (konteringar ?? []).filter((k) => k.transaktion_id === t.id));
    if (!slutlig) continue;
    const plan = planeradeVerifikationer(t as never, slutlig.konto, slutlig.momssats, betalsatt, 'kontantmetoden', slutlig.motkonto ?? undefined,
      slutlig.momsdelar, slutlig.omvand, { betaldag: betaldagar.get(t.id) ?? null, idag: dag }).filter((v) => !v.vantar);
    const fore = bokforda.map((v) => `${v.datum}${v.betalning ? ' (betalning)' : ''}`).sort().join(', ');
    const efter = plan.map((v) => `${v.datum}${v.betalning ? ' (betalning)' : ''}`).sort().join(', ') || 'väntar på betalning';
    if (fore === efter) { totalt.lika++; continue; }
    const namn = `${t.datum} ${t.motpart ?? ''} ${Number(t.belopp).toLocaleString('sv-SE')} kr`;
    if (bokforda.some((v) => arInlamnad(String(v.datum)))) {
      totalt.inlamnade++;
      rader.push(`   INLÄMNAD, rörs inte: ${namn}: ${fore} → ${efter}`);
      continue;
    }
    plan.length ? totalt.flyttas++ : totalt.vantar++;
    totalt.andras++;
    andras.push(t.id);
    rader.push(`   ${namn}: ${fore} → ${efter}`);
  }
  if (!rader.length) continue;
  console.log(`\n${kund.company_name || kund.full_name || kund.email} (${rader.length})`);
  for (const r of rader) console.log(r);

  if (kor && andras.length) {
    const e = await ersattVerifikationer(sb, kund.id, andras);
    const b = await bokforForfallna(sb, { userId: kund.id, transaktionIds: andras, nu: true });
    console.log(`   → ${e.ersatta} borttagna, ${e.inlamnade} låg kvar (inlämnad), ${b.bokforda} bokförda på nytt${b.fel.length ? `, fel: ${b.fel.join('; ')}` : ''}`);
  }
}
console.log(`\n${kor ? 'Gjort' : 'Torrkörning'}: ${totalt.andras} ändras (${totalt.flyttas} får nytt datum, ${totalt.vantar} väntar på betalning), ${totalt.inlamnade} i inlämnade perioder rörs inte, ${totalt.lika} redan rätt.`);
if (!kor) console.log('Kör med --kor för att göra det.');
