import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';

/**
 * Avregistrering från utskicket.
 *
 * GET  → en sida med en knapp. Avregistreringen sker inte redan här, för
 *        företagens skräppostfilter öppnar länkarna i mejlen för att granska
 *        dem, och då hade folk avregistrerats utan att ha klickat.
 * POST → avregistrerar. Både knappen på sidan och Gmails och Outlooks egen
 *        avregistreringsknapp (List-Unsubscribe-Post, ett klick) kommer hit.
 */

const giltig = (t: string | null): t is string => !!t && /^[0-9a-f-]{36}$/i.test(t);

function sida(rubrik: string, text: string, knapp?: string): NextResponse {
  const html = `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${rubrik} – Enkla Bokslut</title><meta name="robots" content="noindex">
<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;background:#f1f5f9;color:#0a233d;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{background:#fff;border-radius:16px;padding:40px 36px;max-width:420px;margin:24px;box-shadow:0 2px 8px rgba(0,0,0,.06);text-align:center}
h1{font-size:22px;margin:0 0 12px}p{font-size:15px;line-height:1.6;color:#33475c;margin:0 0 24px}
button{background:#0a233d;color:#fff;border:0;border-radius:999px;padding:12px 28px;font-size:15px;font-weight:600;cursor:pointer}
.logga{font-weight:800;letter-spacing:-.5px;margin-bottom:24px;font-size:17px}</style></head>
<body><main><div class="logga">Enkla Bokslut</div><h1>${rubrik}</h1><p>${text}</p>${knapp ?? ''}</main></body></html>`;
  return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export async function GET(request: NextRequest) {
  const t = request.nextUrl.searchParams.get('t');
  if (!giltig(t)) return sida('Länken fungerar inte', 'Avregistreringslänken är ofullständig. Svara på mejlet med ”avregistrera” så tar vi bort dig.');
  const { data } = await createServerClient().from('kampanj_mottagare').select('status').eq('token', t).maybeSingle();
  if (data?.status === 'avregistrerad') return sida('Du är avregistrerad', 'Du får inga fler mejl från oss.');
  return sida('Avregistrera dig', 'Klicka på knappen så får du inga fler mejl från oss.',
    `<form method="post"><input type="hidden" name="t" value="${t}"><button type="submit">Avregistrera mig</button></form>`);
}

export async function POST(request: NextRequest) {
  // Gmails ett-klick skickar token i adressen, formuläret i kroppen
  let t = request.nextUrl.searchParams.get('t');
  if (!giltig(t)) t = String((await request.formData().catch(() => null))?.get('t') ?? '');
  if (!giltig(t)) return sida('Länken fungerar inte', 'Avregistreringslänken är ofullständig. Svara på mejlet med ”avregistrera” så tar vi bort dig.');

  const { error } = await createServerClient().from('kampanj_mottagare')
    .update({ status: 'avregistrerad', avregistrerad_at: new Date().toISOString() })
    // En skräppostanmälan ligger kvar som den är: den räknas när utskicket avgör om det ska pausas
    .eq('token', t).not('status', 'in', '(avregistrerad,anmald)');
  if (error) {
    console.error('[kampanj/avregistrera]', error.message);
    return sida('Något gick fel', 'Försök igen om en stund, eller svara på mejlet med ”avregistrera”.');
  }
  return sida('Du är avregistrerad', 'Du får inga fler mejl från oss.');
}
