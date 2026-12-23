import { NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { skickaFakturaMejl, type FakturaMejl } from '@/lib/fakturor/mejl';

/**
 * Fakturasidan på webben mejlar fakturan med PDF:en den byggt i webbläsaren.
 * Kräver inloggning, annars kan vem som helst mejla vad som helst från oss.
 */
export async function POST(request: Request) {
  if (!await userFromRequest(request)) return NextResponse.json({ error: 'Logga in igen för att skicka.' }, { status: 401 });
  try {
    const { pdfBase64, ...mejl } = await request.json() as FakturaMejl & { pdfBase64: string };
    if (!mejl.to || !pdfBase64 || !mejl.fakturaName) {
      return NextResponse.json({ error: 'Saknar e-post, PDF eller fakturanummer' }, { status: 400 });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mejl.to)) return NextResponse.json({ error: 'Ogiltig e-postadress' }, { status: 400 });
    await skickaFakturaMejl(mejl, Buffer.from(pdfBase64, 'base64'));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[fakturor/send-email]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Kunde inte skicka e-post' }, { status: 502 });
  }
}
