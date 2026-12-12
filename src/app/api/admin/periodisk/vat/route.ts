import { NextRequest, NextResponse } from 'next/server';
import { iKo } from '@/lib/ai-anrop';
import { createServerClient } from '@/lib/supabase-server';
import { franKundregister, sokPaWebben, vies } from '@/lib/moms/vatsok';

export const maxDuration = 300;

/**
 * Letar upp köparnas VAT-nummer till periodisk sammanställning och sparar dem
 * på verifikationerna. Anropas av Rapporter för köpare som saknar nummer.
 * Kundregistret först, sedan webben, och bara nummer som VIES godkänner.
 *
 * Hittas inget sparas det också ("ej hittat"), så att sökningen inte körs
 * om varje gång rapporten öppnas. `igen` söker ändå.
 *
 * POST { userId, kopare: [{ namn, ids, ledtradar }] }
 *   → { svar: [{ namn, vat, kalla }] }
 */

interface Kopare { namn: string; ids: string[]; ledtradar: string[] }

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const userId = typeof body.userId === 'string' ? body.userId : '';
  const kopare: Kopare[] = (Array.isArray(body.kopare) ? body.kopare : [])
    .filter((k: Kopare) => typeof k?.namn === 'string' && k.namn.trim() && Array.isArray(k.ids) && k.ids.length)
    .slice(0, 20);
  if (!userId) return NextResponse.json({ error: 'userId krävs' }, { status: 400 });
  if (!kopare.length) return NextResponse.json({ svar: [] });

  const supabase = createServerClient();
  const { data: kunder } = await supabase.from('kunder').select('namn, org_nr, land, vat_nr').eq('user_id', userId);
  const idag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date());

  const svar = await iKo(kopare, 3, async (k) => {
    let vat: string | null = null;
    let kalla = '';
    try {
      const franRegister = franKundregister(k.namn, kunder ?? []);
      if (franRegister) {
        const v = await vies(franRegister);
        if (v.giltig !== false) { vat = franRegister; kalla = `kundregistret${v.namn ? ` · VIES: ${v.namn}` : ''}`; }
      }
      if (!vat) {
        const w = await sokPaWebben(k.namn, k.ledtradar ?? [], userId);
        if (w.vat) {
          const v = await vies(w.vat);
          if (v.giltig) { vat = w.vat; kalla = `webben (${w.kalla || w.foretag}) · VIES: ${v.namn || 'giltigt'}`; }
          else if (v.giltig === null) { vat = w.vat; kalla = `webben (${w.kalla || w.foretag}) · VIES svarade inte, kontrollera`; }
          else kalla = `ej hittat ${idag}: ${w.vat} finns inte i VIES`;
        } else kalla = `ej hittat ${idag}: ${w.motivering}`;
      }
    } catch (err) {
      return { namn: k.namn, vat: null, kalla: `Sökningen misslyckades: ${err instanceof Error ? err.message : String(err)}` };
    }
    const { error } = await supabase.from('verifikationer')
      .update({ kund_vat_nummer: vat, kund_vat_kalla: kalla.slice(0, 500) })
      .in('id', k.ids).eq('user_id', userId);
    if (error) return { namn: k.namn, vat: null, kalla: `Kunde inte spara: ${error.message}` };
    return { namn: k.namn, vat, kalla };
  });
  return NextResponse.json({ svar });
}
