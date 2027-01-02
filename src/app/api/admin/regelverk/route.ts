import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { createServerClient } from '@/lib/supabase-server';
import { Regelverksfel, angra, arSlag, hamtaHistorik, hamtaRegelverk, sparaPost, taBortPost, type Post } from '@/lib/regelverk';

/**
 * Regelverket: reglerna, kontona och leverantörerna som Flöde bokför efter.
 *
 *   GET               { poster }
 *   GET ?historik=1   { historik }, nyast först
 *   GET ?fil=xlsx     allt som en Excelfil, en flik per slag
 *   PUT               { slag, nyckel, data, andradAt } → { nyckel }. Utan andradAt läggs posten till.
 *   DELETE            { slag, nyckel }
 *   POST              { angra: historikens id }
 */

const fel = (err: unknown) => {
  if (err instanceof Regelverksfel) return NextResponse.json({ error: err.message }, { status: 400 });
  console.error('[admin/regelverk]', err);
  return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
};

function excel(poster: Post[]): Buffer {
  const wb = XLSX.utils.book_new();
  const blad = (namn: string, rubriker: string[], rader: string[][], bredder: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet([rubriker, ...rader]);
    ws['!cols'] = bredder.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, namn);
  };
  blad('Regler', ['Regel-ID', 'Kategori', 'Gäller när', 'Regel', 'Regeltyp'],
    poster.flatMap((p) => (p.slag === 'regel' ? [[p.nyckel, p.data.kategori, p.data.villkor, p.data.regel, p.data.typ]] : [])), [10, 18, 50, 110, 18]);
  blad('Konton', ['Konto', 'Kontonamn', 'Beskrivning', 'Momsfält', 'NE', 'PS'],
    poster.flatMap((p) => (p.slag === 'konto' ? [[p.nyckel, p.data.namn, p.data.beskrivning, p.data.falt, p.data.ne, p.data.ps]] : [])), [8, 40, 110, 10, 8, 10]);
  blad('Leverantörer', ['Leverantör', 'Organisationsnummer/VAT', 'Land', 'Instruktion till AI', 'Kopplade regler'],
    poster.flatMap((p) => (p.slag === 'leverantor' ? [[p.data.namn, p.data.nummer, p.data.land, p.data.instruktion, p.data.regler.join(', ')]] : [])), [36, 26, 14, 110, 30]);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const supabase = createServerClient();
  try {
    if (q.get('synk')) {
      const { data, error } = await supabase.from('regelverk_synk').select('klar_at, fel').single();
      if (error) throw new Error('Kunde inte läsa synkstatus');
      return NextResponse.json(data);
    }
    if (q.get('historik')) return NextResponse.json({ historik: await hamtaHistorik(supabase) });
    const poster = await hamtaRegelverk(supabase);
    if (q.get('fil') === 'xlsx') {
      return new NextResponse(new Uint8Array(excel(poster)), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="Regelverk ${new Date().toISOString().slice(0, 10)}.xlsx"`,
        },
      });
    }
    return NextResponse.json({ poster });
  } catch (err) {
    return fel(err);
  }
}

export async function PUT(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  if (!arSlag(b.slag) || !b.data || typeof b.data !== 'object') return NextResponse.json({ error: 'slag och data krävs' }, { status: 400 });
  try {
    const nyckel = await sparaPost(createServerClient(), b.slag, String(b.nyckel ?? '').trim(), b.data, typeof b.andradAt === 'string' ? b.andradAt : null);
    return NextResponse.json({ nyckel });
  } catch (err) {
    return fel(err);
  }
}

export async function DELETE(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  if (!arSlag(b.slag) || typeof b.nyckel !== 'string') return NextResponse.json({ error: 'slag och nyckel krävs' }, { status: 400 });
  try {
    await taBortPost(createServerClient(), b.slag, b.nyckel);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fel(err);
  }
}

export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  if (!Number.isInteger(b.angra)) return NextResponse.json({ error: 'angra krävs' }, { status: 400 });
  try {
    await angra(createServerClient(), b.angra);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fel(err);
  }
}
