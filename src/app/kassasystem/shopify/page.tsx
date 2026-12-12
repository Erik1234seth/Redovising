import type { Metadata } from 'next';
import {
  GuideHero,
  GuideStegLista,
  GuideInnehall,
  GuideBraAttVeta,
  GuideAvslut,
  ikoner,
  type GuideSteg,
  type GuideFakta,
} from '@/components/GuideDelar';

// Guide i samma serie som /bankkoppling och /kassasystem/zettle, se
// src/components/GuideDelar.tsx. I appen heter sidan "Bank & kopplingar".

const TITEL = 'Koppla Shopify | Enkla Bokslut';
const BESKRIVNING =
  'Så kopplar du din Shopify-butik till Enkla Bokslut, steg för steg. Försäljningen hämtas automatiskt varje morgon och bokförs som en dagskassa. Vi får bara läsa och kan inte ändra något i butiken.';
const URL = 'https://enklabokslut.se/kassasystem/shopify';

export const metadata: Metadata = {
  title: TITEL,
  description: BESKRIVNING,
  alternates: { canonical: URL },
  openGraph: {
    type: 'website',
    locale: 'sv_SE',
    url: URL,
    siteName: 'Enkla Bokslut',
    title: TITEL,
    description: BESKRIVNING,
  },
};

const steg: GuideSteg[] = [
  {
    title: 'Logga in i Enkla Bokslut',
    body: 'Gå till app.enklabokslut.se och logga in på ditt konto.',
  },
  {
    title: 'Öppna Bank & kopplingar',
    body: 'Under Bank & kopplingar i sidomenyn hittar du allt du kan koppla: kassa, webbutik och bank.',
  },
  {
    title: 'Skriv in din butiks adress',
    body: 'Fyll i din Shopify-adress, till exempel din-butik.myshopify.com. Du hittar den i Shopify under Inställningar → Domäner.',
  },
  {
    title: 'Klicka på "Koppla Shopify"',
    body: 'Du skickas vidare till Shopify. Logga in och godkänn att appen Enkla Bokslut installeras i din butik.',
    trygg: 'Vi får bara läsa. Vi kan inte ändra ordrar, produkter eller priser, och vi kan inte flytta pengar.',
  },
  {
    title: 'Klart, försäljningen hämtas direkt',
    body: 'När du kommer tillbaka hämtar vi all försäljning sedan årets början. Efter det hämtas nya ordrar automatiskt varje morgon.',
  },
];

const bokfors = [
  'Försäljning per momssats (25, 12 och 6 %)',
  'Betalsätt, till exempel Shopify Payments, PayPal och Klarna',
  'Returer och återbetalningar',
  'Shopify Payments avgifter',
  'Utbetalningar från Shopify till ditt bankkonto',
];

const braAttVeta: GuideFakta[] = [
  {
    title: 'Inget att exportera',
    body: 'Du behöver inte exportera eller mejla något. Vi hämtar butikens försäljning direkt från Shopify.',
    icon: ikoner.inbox,
  },
  {
    title: 'En verifikation per dag',
    body: 'Varje dag med försäljning bokförs som en dagskassa och blir en egen verifikation i din bokföring.',
    icon: ikoner.verifikation,
  },
  {
    title: 'Hämta om när du vill',
    body: 'Du kan när som helst hämta om manuellt under Bank & kopplingar.',
    icon: ikoner.hamtaOm,
  },
];

export default function ShopifyGuidePage() {
  return (
    <div className="bg-white">
      <GuideHero
        titel="Koppla Shopify"
        ingress="Har du en webbutik i Shopify kan du koppla den direkt till Enkla Bokslut. Vi hämtar butikens försäljning och bokför varje dag som en dagskassa."
      />
      <GuideStegLista
        steg={steg}
        ingress="Din butiks försäljning bokförs automatiskt, varje dag. Så här kopplar du i appen."
      />
      <GuideInnehall
        rubrik="Det här bokför vi åt dig"
        ingress="Allt hämtas direkt från Shopify."
        rader={bokfors}
      />
      <GuideBraAttVeta fakta={braAttVeta} />
      <GuideAvslut
        rubrik="Redo att koppla Shopify?"
        fler={[
          { href: '/kassasystem/zettle', text: 'Så kopplar du Zettle' },
          { href: '/bankkoppling', text: 'Så kopplar du banken' },
        ]}
      />
    </div>
  );
}
