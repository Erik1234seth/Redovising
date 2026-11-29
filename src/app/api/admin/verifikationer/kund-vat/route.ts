import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { normaliseraVat, vatFel } from '@/lib/moms/periodisk';

/**
 * Köparens VAT-nummer på en verifikation, till periodisk sammanställning.
 * Skrivs in för hand i Rapporter när verifikationen inte har det från Flöde,
 * som SIE-filens försäljningar. Tomt tar bort det.
 *
 * POST { id, vat } → { vat }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'id krävs' }, { status: 400 });
  const vat = normaliseraVat(typeof body.vat === 'string' ? body.vat : '') || null;
  const fel = vat ? vatFel(vat) : null;
  if (vat && fel) return NextResponse.json({ error: `${vat} ${fel}` }, { status: 400 });

  // Ett nummer som tas bort ska inte letas upp automatiskt igen nästa gång rapporten öppnas
  const idag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date());
  const kalla = vat ? null : `ej hittat ${idag}: borttaget för hand`;
  const { data, error } = await createServerClient().from('verifikationer').update({ kund_vat_nummer: vat, kund_vat_kalla: kalla }).eq('id', id).select('id');
  if (error) return NextResponse.json({ error: `Kunde inte spara: ${error.message}` }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Verifikationen finns inte längre — ladda om sidan' }, { status: 404 });
  return NextResponse.json({ vat, kalla });
}
