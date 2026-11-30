import { handleCallback } from '@vercel/queue';
import { korKo } from '@/lib/agent/ko';

/**
 * AI-medarbetarens kö (ämnet agent, kopplat i vercel.json). Varje meddelande
 * är bara ett "titta i kön": korKo() startar väntande jobb och driver
 * pågående sessioner tills de är klara eller tiden tar slut, och väcker kön
 * igen om något är kvar (@/lib/agent/vacka). Allt är säkert att köra flera
 * gånger, så ett meddelande som levereras två gånger gör ingen skada.
 */
export const maxDuration = 300;

export const POST = handleCallback<{ nar: number }>(
  async () => {
    await korKo(Date.now() + 270_000);
  },
  {
    retry: (_err, metadata) => (metadata.deliveryCount >= 3 ? { acknowledge: true } : { afterSeconds: 20 }),
  },
);
