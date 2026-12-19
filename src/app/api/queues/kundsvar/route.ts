import { handleCallback } from '@vercel/queue';
import { createServerClient } from '@/lib/supabase-server';
import { behandlaSvar, vackSvaren, type KundsvarMeddelande } from '@/lib/kundfragor/svar';

/**
 * Konterar om köpen kunden svarat på (ämnet kundsvar, kopplat i vercel.json).
 * Ett svar väcker kön; hinner inte allt i en omgång, eller läser Flöde en ny
 * fil, läggs kunden i kön igen. Ett extra meddelande gör inget: det som redan
 * är behandlat tas inte om.
 */
export const maxDuration = 800;

export const POST = handleCallback<KundsvarMeddelande>(
  async ({ userId }) => {
    const r = await behandlaSvar(createServerClient(), userId);
    console.log('[queues/kundsvar]', userId, JSON.stringify(r));
    if (r.igenOm !== null) await vackSvaren(userId, r.igenOm);
  },
  {
    retry: (_err, metadata) => (metadata.deliveryCount >= 3 ? { acknowledge: true } : { afterSeconds: 60 }),
  },
);
