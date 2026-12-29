import { NextResponse, type NextRequest } from 'next/server';
import { LANK_KAKA, lasNyckel } from '@/lib/kundfragor/lank';

/**
 * Den personliga länken i frågemejlet (app.enklabokslut.se/f/…): öppnar
 * kundens frågor utan inloggning. Med ?till=bokslut är det frågorna inför
 * bokslutet. En länk som är för gammal leder till samma
 * sida, där kunden får logga in.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ nyckel: string }> }) {
  const { nyckel } = await params;
  const kund = lasNyckel(nyckel);
  const sidan = request.nextUrl.searchParams.get('till') === 'bokslut' ? '/fragor/bokslut' : '/fragor';
  const res = new NextResponse(null, {
    status: 303,
    headers: { Location: kund ? `${sidan}?lank=1` : sidan, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  });
  if (kund) {
    res.cookies.set(LANK_KAKA, nyckel, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/fragor', maxAge: kund.sekunderKvar,
    });
  }
  return res;
}
