import type { SupabaseClient } from '@supabase/supabase-js';
import { callOpenAI, parseJSON } from '../inmail/openai-client';
import { ENKLA_BOKSLUT_CONTEXT } from '../inmail/service-context';
import { REPLY_RULES } from '../inmail/reply-rules';
import { anteckningarForPrompt } from '../inkorg/anteckningar';
import { fardigText } from './lead-welcome';

/**
 * AI:ns svar på det besökaren skrev i anteckningsfältet i popupen eller
 * kontaktformuläret. Svaret får en egen del i välkomstmejlet, under rubriken
 * "Svar på det du undrade", och mejlet går ut direkt utan att någon läser det
 * först.
 *
 * Den färdigskrivna delen skickas med i prompten så att svaret inte säger emot
 * eller upprepar den. En fråga får alltid ett svar, också när den färdiga
 * delen tar upp samma sak: annars ser det ut som att vi inte läst frågan.
 */

const ANTECKNING_MAX_TECKEN = 4000;

export interface AnteckningSvar {
  /** Svaret, ren text. Tom när anteckningen inte innehåller något att svara på. */
  svar: string;
  /** False när verksamheten uppenbart inte passar tjänsten. Då skickas bara svaret. */
  passar: boolean;
}

/** Null om AI-anropet inte gick. Då går standardmejlet ut i stället. */
export async function svaraPaAnteckning(params: {
  supabase: SupabaseClient;
  email: string;
  anteckning: string;
  /** Sant när personen redan är kund. */
  kund?: boolean;
}): Promise<AnteckningSvar | null> {
  const mall = fardigText();
  const omKunden = params.kund
    ? `\n\nPersonen är redan kund hos oss och har ett konto. Frågar personen vad det kostar svarar du med priset ovan, utan att nämna andra priser. Bara om personen själv skriver att hen har ett annat pris i dag säger du att det fortsätter att gälla. Skriv inga gamla belopp.\nDu ser inte kundens bokföring eller underlag. Gäller frågan dem skriver du att det inte går att svara på här, och att kunden kan logga in på app.enklabokslut.se eller svara på mejlet.`
    : '';

  const systemPrompt = `${ENKLA_BOKSLUT_CONTEXT}

Du jobbar på Enkla Bokslut. En person har fyllt i formuläret på vår hemsida och skrivit något i fältet för anteckningar. Personen får automatiskt ett mejl som går ut direkt, utan att någon läser det först. Mejlet innehåller redan den här färdigskrivna delen:

"""
${mall}
"""${omKunden}

Din uppgift är att skriva den del av mejlet som svarar på det personen skrev. Den står under rubriken "Svar på det du undrade", efter inledningen ("Hej <namn>, Tack för dina svar!") och före den färdigskrivna delen.

- Svara på alla frågor och önskemål i anteckningen. Börja direkt med svaret.
- Tar den färdigskrivna delen redan upp det personen frågar om svarar du ändå, men kort, med en eller två meningar som stämmer med den. Ta inte upp något därifrån som personen inte frågat om.
- Skriv ingen rubrik, den finns redan.
- Finns det ingen fråga eller inget önskemål att svara på (bara en kort beskrivning av verksamheten, ett test, nonsens eller tomt) sätter du svar till en tom sträng.
- Hälsa inte och tacka inte för formuläret, det gör inledningen redan.
- Skriv på samma språk som personen skrev på.
- Lova aldrig något du inte vet att vi gör, och hitta inte på priser, tider eller villkor.
- Frågor om skatt, moms och avdrag svarar du på i stora drag. Skriv inga belopp, procentsatser eller gränsvärden som inte står i informationen ovan, och skriv att vi tittar på vad som gäller för just deras firma när vi gör bokföringen.
- Sätt passar till false bara när det tydligt framgår att verksamheten inte passar tjänsten, till exempel ett aktiebolag eller en förening. Då skickas bara ditt svar, utan rubriken och den färdigskrivna delen, så det ska då stå på egna ben och förklara vänligt vad vi gör och inte gör. Annars är passar true.

${REPLY_RULES}

Returnera JSON:
{
  "svar": "...",
  "passar": boolean
}${await anteckningarForPrompt(params.supabase, { email: params.email })}`;

  try {
    const raw = await callOpenAI({
      anrop: { steg: 'svar-pa-anteckning' },
      model: 'gpt-6.2-sol',
      effort: 'low',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Anteckning:\n${params.anteckning.slice(0, ANTECKNING_MAX_TECKEN)}` },
      ],
      responseFormat: { type: 'json_object' },
      maxTokens: 8000,
    });
    const svar = parseJSON<Partial<AnteckningSvar>>(raw);
    return {
      svar: typeof svar.svar === 'string' ? svar.svar.trim() : '',
      passar: svar.passar !== false,
    };
  } catch (err) {
    console.error('[anteckning-svar] AI-anropet misslyckades:', err instanceof Error ? err.message : err);
    return null;
  }
}
