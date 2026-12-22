import { NextResponse, type NextRequest } from 'next/server';
import { LANK_KAKA, lasNyckel } from '@/lib/kundfragor/lank';

/**
 * Den personliga länken i frågemejlet (app.enklabokslut.se/f/…): öppnar
 * kundens frågor utan inloggning. En länk som är för gammal leder till samma
 * sida, där kunden får logga in.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ nyckel: string }> }) {
  const { nyckel } = await params;
  const kund = lasNyckel(nyckel);
  const res = new NextResponse(null, {
    status: 303,
    headers: { Location: kund ? '/fragor?lank=1' : '/fragor', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  });
  if (kund) {
    res.cookies.set(LANK_KAKA, nyckel, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/fragor', maxAge: kund.sekunderKvar,
    });
  }
  return res;
}
