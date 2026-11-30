import { after } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { validateTwilioSignature, resolveWebhookUrl, sendSms, emptyTwiml } from '@/lib/sms/twilio';
import { normalizePhone } from '@/lib/sms/phone';
import { identifySender } from '@/lib/sms/identify';
import { generateSmsReply } from '@/lib/sms/answer';
import { notifyIncomingSms } from '@/lib/sms/notify';
import { skapaArendenFranMeddelande } from '@/lib/arenden/fran-meddelande';
import { kollaArenden } from '@/lib/arenden/ai-koll';
import { agentPa } from '@/lib/agent/brytare';
import { laggJobb } from '@/lib/agent/ko';

// AI-svaret plus två vektorsökningar tar längre tid än Twilios webhook-timeout på 15 s.
// Därför kvitteras webhooken direkt och svaret genereras efteråt, via Twilios
// REST-API istället för TwiML.
//
// AI-svaret skickas INTE härifrån. Det sparas som ett utkast (status 'draft')
// och går ut först när någon tryckt Skicka i adminpanelen, i inkorgen, /admin/inkorg.
// Fram till dess får personen som messat inget svar alls — förr kom det inom
// någon halvminut. Det är priset för att ingenting går ut ogranskat, och det
// är därför utkasten har en egen sida med räknare i navigeringen istället för
// att bara ligga i tidslinjen.
//
// Opt-in-bekräftelsen nedan går fortfarande direkt: den är en fast mening,
// inte AI-genererad, och ett svar på START som dröjer är obegripligt.
export const maxDuration = 120;

/** Ord som stänger av utskick. Twilios inbyggda opt-out är på engelska. */
const STOP_WORDS = ['stopp', 'stop', 'avsluta', 'avregistrera', 'sluta', 'unsubscribe'];
const START_WORDS = ['start', 'starta', 'ja tack'];

/**
 * Tak för utgående rader per nummer och rullande timme.
 *
 * Räknar även utkast, inklusive slängda. Sedan svaren blev utkast kan inget gå
 * i loop av sig självt längre — det taket skyddar numera mot att någon som
 * spammar oss kostar oss ett AI-anrop per SMS.
 */
const MAX_OUT_PER_HOUR = 10;

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function log(
  supabase: SupabaseClient,
  row: {
    phone: string;
    direction: 'in' | 'out';
    body: string;
    twilio_sid?: string | null;
    user_id?: string | null;
    status?: string | null;
    error?: string | null;
  },
) {
  const { error } = await supabase.from('sms_messages').insert(row);
  if (error) console.error('[sms] kunde inte logga meddelande:', error.message);
}

export async function POST(request: Request) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) {
    console.error('[sms] TWILIO_AUTH_TOKEN saknas — webhooken är avstängd');
    return emptyTwiml();
  }

  // Twilio postar form-encoded, inte JSON
  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) params[k] = typeof v === 'string' ? v : '';

  const valid = validateTwilioSignature({
    signature: request.headers.get('x-twilio-signature'),
    url: resolveWebhookUrl(request),
    body: params,
    authToken,
  });

  if (!valid) {
    console.warn('[sms] ogiltig Twilio-signatur, requesten slängd');
    return new Response('Forbidden', { status: 403 });
  }

  const from = normalizePhone(params.From);
  const body = (params.Body ?? '').trim();
  const messageSid = params.MessageSid || params.SmsSid || null;

  if (!from || !body) return emptyTwiml();

  // Svara aldrig på oss själva — ett SMS från vårt eget nummer betyder att något
  // gått i loop, och att svara på det gör loopen självgående.
  if (from === normalizePhone(process.env.TWILIO_PHONE_NUMBER)) {
    console.warn('[sms] meddelande från vårt eget nummer, ignoreras');
    return emptyTwiml();
  }

  const supabase = getSupabase();

  // Twilio gör om leveransen om vi svarar långsamt eller med fel. Utan dedupe
  // skulle samma fråga besvaras flera gånger.
  if (messageSid) {
    const { data: seen } = await supabase
      .from('sms_messages')
      .select('id')
      .eq('twilio_sid', messageSid)
      .maybeSingle();
    if (seen) {
      console.log(`[sms] ${messageSid} redan hanterat, hoppar över`);
      return emptyTwiml();
    }
  }

  const sender = await identifySender(supabase, from);
  await log(supabase, {
    phone: from,
    direction: 'in',
    body,
    twilio_sid: messageSid,
    user_id: sender.userId,
  });

  // Mejla oss om varje inkommande SMS, även STOPP och START
  after(() => notifyIncomingSms({ from, body, sender }).catch((err) =>
    console.error('[sms] notismejlet kastade:', err)));

  // Avregistrering och återregistrering hanteras här, aldrig av AI:n
  const normalized = body.toLowerCase().replace(/[.!?]/g, '').trim();

  if (STOP_WORDS.includes(normalized)) {
    await supabase.from('sms_optouts').upsert({ phone: from });
    console.log(`[sms] ${from} har avregistrerat sig`);
    return emptyTwiml();
  }

  if (START_WORDS.includes(normalized)) {
    await supabase.from('sms_optouts').delete().eq('phone', from);
    after(async () => {
      const reply = 'Hej igen. Du får SMS fran oss igen. Skriv STOPP nar du vill sluta.';
      try {
        const sid = await sendSms({ to: from, body: reply });
        await log(getSupabase(), { phone: from, direction: 'out', body: reply, twilio_sid: sid, status: 'sent' });
      } catch (err) {
        console.error('[sms] kunde inte skicka opt-in-bekräftelse:', err);
      }
    });
    return emptyTwiml();
  }

  const { data: optout } = await supabase
    .from('sms_optouts')
    .select('phone')
    .eq('phone', from)
    .maybeSingle();

  if (optout) {
    console.log(`[sms] ${from} är avregistrerad, inget svar skickas`);
    return emptyTwiml();
  }

  // AI-medarbetaren tar över svaret och ärendena (@/lib/agent)
  if (agentPa() && await laggJobb({
    typ: 'sms', personKey: sender.email ?? from, userId: sender.userId,
    ref: { typ: 'sms', id: messageSid ?? undefined, fran: from },
  })) {
    return emptyTwiml();
  }

  // Kvittera Twilio direkt, gör resten efteråt
  after(async () => {
    const sb = getSupabase();
    try {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count } = await sb
        .from('sms_messages')
        .select('id', { count: 'exact', head: true })
        .eq('phone', from)
        .eq('direction', 'out')
        .gte('created_at', since);

      if ((count ?? 0) >= MAX_OUT_PER_HOUR) {
        console.warn(`[sms] taket på ${MAX_OUT_PER_HOUR} svar/timme nått för ${from}`);
        await log(sb, {
          phone: from, direction: 'out', body: '(ej skickat)',
          user_id: sender.userId, status: 'rate_limited',
        });
        return;
      }

      const reply = await generateSmsReply({ supabase: sb, phone: from, message: body, sender });

      if (!reply) {
        console.warn(`[sms] tomt AI-svar för ${from}`);
        return;
      }

      // Utkast, inte utskick. Raden plockas upp av inkorgen, /admin/inkorg.
      await log(sb, {
        phone: from, direction: 'out', body: reply,
        user_id: sender.userId, status: 'draft',
      });

      // Ger SMS:et något vi ska göra senare blir det ett ärende
      const { data: tidigare } = await sb.from('sms_messages')
        .select('direction, body, status').eq('phone', from)
        .order('created_at', { ascending: false }).limit(12);
      await skapaArendenFranMeddelande({
        supabase: sb,
        kanal: 'sms',
        ref: messageSid ?? `${from}-${Date.now()}`,
        personKey: sender.email ?? from,
        personNamn: sender.name,
        meddelande: body,
        historik: (tidigare ?? [])
          .filter((m) => m.direction === 'in' || ['sent', 'delivered', 'draft'].includes(m.status ?? ''))
          .reverse()
          .map((m) => `${m.direction === 'in' ? 'Kund' : 'Vi'}: ${m.body}`)
          .join('\n'),
        vartSvar: reply,
      });

      // SMS:et kan också betyda att ett äldre ärende är gjort
      await kollaArenden({ supabase: sb, personKey: sender.email ?? from })
        .catch((err) => console.error('[sms] ai-koll av ärenden:', err instanceof Error ? err.message : err));

      console.log(
        `[sms] utkast till ${from} väntar på godkännande ` +
          `(${sender.kind}, konto: ${sender.hasAccount ? sender.account?.matchedBy ?? 'ja' : 'nej'}, ${reply.length} tecken)`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[sms] kunde inte skriva utkast till ${from}:`, msg);
      await log(sb, {
        phone: from, direction: 'out', body: '(inget utkast skrevs)',
        user_id: sender.userId, status: 'failed', error: msg,
      });
    }
  });

  return emptyTwiml();
}
