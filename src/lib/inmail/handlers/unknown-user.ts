import { SupabaseClient } from '@supabase/supabase-js';
import { callOpenAI, parseJSON } from '../openai-client';
import { ENKLA_BOKSLUT_CONTEXT } from '../service-context';
import { REPLY_RULES } from '../reply-rules';
import { anteckningarForPrompt } from '../../inkorg/anteckningar';
import { byggMejlkontext } from '../../mejlkontext';
import { tidigarePrisRegel, TIDIGARE_PRIS_LANK } from '../../tidigare-pris';
import { kampanjHistorik } from '../../kampanj';

// Förut 1000 tecken av mejlet och de sista 3000 av tråden. Ett långt frågemejl
// från ett lead blev då början (hälsningen) plus slutet (sista frågorna, som
// ligger sist i tråden) — allt däremellan föll bort och besvarades aldrig.
// Taken finns bara som skydd mot extremfall. Historiken är redan kapad till
// 40 000 tecken i byggMejlkontext; resten är marginal för SMS-konversationen.
const MEJL_MAX_TECKEN = 20000;
const HISTORIK_MAX_TECKEN = 50000;

interface InitialReply {
  isInterested: boolean;
  isExistingCustomer: boolean;
  includeLink: boolean;
  message: string;
}

async function generateInitialReply(
  body: string,
  subject: string,
  registrationLink: string,
  history?: string,
  attachmentNames: string[] = [],
  anteckningar = '',
  prisRegel = '',
): Promise<InitialReply> {
  const systemPrompt = `${ENKLA_BOKSLUT_CONTEXT}
${prisRegel ? `
OM AVSÄNDAREN:
${prisRegel}
` : ''}
Du jobbar på Enkla Bokslut och svarar en potentiell kund. Håll det kort. Ingen säljig ton, inga tomma fraser. Svara rakt på frågan, var hjälpsam och professionell men avslappnad.

${prisRegel
  ? `Personen har rätt till det tidigare priset. Lägg med registreringslänken (${registrationLink}) om de tydligt vill komma igång eller skapa konto, eller när priset tas upp i svaret, och sätt då includeLink till true. Skriv då att länken är för att få det tidigare priset och att de ska registrera sig via just den. Använd aldrig den vanliga registreringslänken. Annars svarar du bara på frågan.`
  : `Lägg bara med registreringslänken (${registrationLink}) om de tydligt vill komma igång eller skapa konto, och sätt då includeLink till true. Annars svarar du bara på frågan.`} Andra länkar får du bara använda om de står i länkregistret och passar frågan.
${attachmentNames.length ? `
Personen har bifogat filer. De är redan sparade, och att vi tagit emot dem bekräftas automatiskt i ett eget stycke efter ditt svar. Nämn inte filerna och ställ inga frågor om dem.
Innehåller mejltexten ingen egen fråga eller begäran utöver filerna (tom text, bara en hälsning eller signatur, "se bifogat" och liknande), sätt message till en tom sträng och includeLink till false. Då skickas bara bekräftelsen.
` : ''}
${history ? `
Det här är ett svar i en pågående mejlkonversation, inte första kontakten. Hälsa inte som om ni aldrig pratat, och upprepa inte sådant som redan står i historiken. Har länken redan skickats behöver den inte med igen.
` : ''}
${REPLY_RULES}

Returnera JSON:
{
  "isInterested": boolean,
  "isExistingCustomer": boolean,
  "includeLink": boolean,
  "message": "..."
}${anteckningar}`;

  const userContent = [
    `Ämne: ${subject || '(inget ämne)'}`,
    attachmentNames.length ? `Bilagor: ${attachmentNames.join(', ')}` : '',
    history ? `\nTidigare i tråden:\n${history.slice(-HISTORIK_MAX_TECKEN)}` : '',
    `\nMejltext:\n${body.slice(0, MEJL_MAX_TECKEN)}`,
  ].join('\n');

  const raw = await callOpenAI({
    anrop: { steg: 'mejl-okand-avsandare' },
    model: 'gpt-6.2-sol',
    effort: 'low',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    responseFormat: { type: 'json_object' },
    maxTokens: 8000,
  });

  return parseJSON<InitialReply>(raw);
}

export async function handleUnknownUser(params: {
  supabase: SupabaseClient;
  senderEmail: string;
  subject: string;
  body: string;
  gmailThreadId: string;
  messageId: string;
  /** Sätts när det här är ett svar i en tråd, inte första mejlet. */
  emailHistory?: string;
  /** Namnen på bifogade filer. De är redan sparade som underlag. */
  attachmentNames?: string[];
  /** SMS-konversationen med samma person, så att svaret kan bygga på den. */
  smsKontext?: string;
}): Promise<{ action: string; replyBody: string }> {
  const { supabase, senderEmail, subject, body, gmailThreadId, messageId, smsKontext } = params;
  // Historiken ur mejlarkivet, utan mejlet som besvaras — det står för sig som
  // "Mejltext". Tråden från Apps Script har det nya mejlet sist, så med den kom
  // samma text med två gånger. Tråden används bara om arkivet inte gick att läsa.
  const arkiv = await byggMejlkontext(supabase, { userId: null, emails: [senderEmail], utanMessageId: messageId })
    .catch(() => '');
  // Svarar personen på utskicket står vårt mejl först. Det gick via Resend och finns inte i arkivet.
  const utskick = await kampanjHistorik(supabase, senderEmail).catch(() => '');
  const emailHistory = [utskick, arkiv || params.emailHistory, smsKontext].filter(Boolean).join('\n\n') || undefined;
  const attachmentNames = params.attachmentNames ?? [];

  // Skapa konto-länken ur länkregistret (knowledge/lankregister.md). Förut gick
  // länken till /skaffa, men registret säger att den som vill komma igång ska
  // till registreringen.
  // Hade vi kontakt före prishöjningen får de länken med det tidigare priset.
  const prisRegel = await tidigarePrisRegel(supabase, [senderEmail]);
  const registrationLink = prisRegel ? TIDIGARE_PRIS_LANK : 'https://www.enklabokslut.se/?start=bli-kund&k=ai-mejl';

  let reply: InitialReply;
  try {
    reply = await generateInitialReply(body, subject, registrationLink, emailHistory, attachmentNames,
      await anteckningarForPrompt(supabase, { email: senderEmail }),
      prisRegel);
  } catch (err) {
    // Inget standardsvar här. Tidigare gick ett hårdkodat "registrera dig"-mejl ut
    // så fort AI:n fallerade — även till avsändare som aldrig frågat efter det, som
    // automatiska notismejl. Utan replyBody skapar Apps Script inget utkast, och
    // mejlet får hanteras för hand i stället.
    console.error('[unknown-user] generateInitialReply failed:', err);
    return { action: 'unknown_user_failed', replyBody: '' };
  }

  if (reply.isExistingCustomer) {
    return {
      action: 'unknown_user_existing',
      replyBody: `Hej!\n\nVi kunde inte hitta något konto kopplat till ${senderEmail}.\n\nKontrollera att du mejlar från samma adress som du registrerade dig med. Har du frågor är det bara att svara på det här mejlet.`,
    };
  }

  // Tråden antecknas alltid, inte bara när länken gick med.
  //
  // Förut skrevs raden enbart om `includeLink` var sant. Den som svarade "nej
  // tack" eller ställde en fråga utan att vilja komma igång lämnade alltså inget
  // spår alls — och för påminnelsejobbet såg det ut som om personen aldrig hört
  // av sig. Att få en påminnelse efter att uttryckligen ha tackat nej är det
  // sämsta utskicket vi kan göra.
  //
  // Tillståndet skiljer ändå på de två: `prospect:` betyder att vi skickat
  // länken och har ett lead att följa upp, `kontakt:` att personen skrivit men
  // inte är på väg att registrera sig. Båda räknas som svar.
  const state = reply.includeLink ? `prospect:${senderEmail}` : `kontakt:${senderEmail}`;

  await noteraLeadTrad(supabase, { gmailThreadId, messageId, state });

  return {
    action: reply.includeLink ? 'unknown_user_prospect' : 'unknown_user_general',
    replyBody: reply.message,
  };
}

/**
 * Antecknar leadets tråd i email_threads. `prospect:` betyder att vi skickat
 * registreringslänken, `kontakt:` att personen skrivit. Påminnelsejobbet
 * (@/lib/leads/reminders) räknar båda som svar, så den som hört av sig får
 * ingen påminnelse. AI-medarbetaren använder den här när den svarar leads.
 */
export async function noteraLeadTrad(
  supabase: SupabaseClient,
  { gmailThreadId, messageId, state }: { gmailThreadId: string; messageId: string; state: string },
): Promise<void> {
  // Ingen unik nyckel på gmail_thread_id, så en blind insert ger en dubblett
  // vid varje svar — och `/api/inmail/reply` läser tråden med .single(), som
  // slutar fungera så fort det finns två rader.
  const { data: thread } = await supabase
    .from('email_threads')
    .select('id, state')
    .eq('gmail_thread_id', gmailThreadId)
    .limit(1)
    .maybeSingle();

  const { error } = thread
    ? await supabase
        .from('email_threads')
        .update({
          last_message_id: messageId,
          updated_at: new Date().toISOString(),
          // En tråd som en gång blivit prospect ska inte degraderas till kontakt
          // för att nästa mejl råkade vara en följdfråga utan länk.
          ...(thread.state?.startsWith('prospect:') ? {} : { state }),
        })
        .eq('id', thread.id)
    : await supabase.from('email_threads').insert({
        gmail_thread_id: gmailThreadId,
        last_message_id: messageId,
        transaction_ids: [],
        state,
      });

  if (error) console.error('[unknown-user] kunde inte spara tråden:', error.message);
}
