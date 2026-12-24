import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { flodeExcel } from '@/lib/kontering/omgang/excel';

export const maxDuration = 120;

/**
 * Kundens transaktioner i Flöde som Excel, med kontering, motivering,
 * beslutslogg, modell och kostnad (@/lib/kontering/omgang/excel).
 *
 * GET ?userId=&namn=  namn är kundens namn i listan, för filnamnet
 */
export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId');
  if (!userId) return NextResponse.json({ error: 'userId krävs' }, { status: 400 });
  const kund = (request.nextUrl.searchParams.get('namn') ?? '').replace(/[^\p{L}\p{N} .&-]/gu, '').trim().slice(0, 80);
  try {
    const { fil } = await flodeExcel(createServerClient(), userId);
    const namn = `Flöde ${kund} ${new Date().toISOString().slice(0, 10)}.xlsx`.replace(/ +/g, ' ');
    return new NextResponse(new Uint8Array(fil), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        // Å, ä och ö får bara stå i den kodade formen
        'Content-Disposition': `attachment; filename="flode.xlsx"; filename*=UTF-8''${encodeURIComponent(namn)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[admin/flode/excel]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
