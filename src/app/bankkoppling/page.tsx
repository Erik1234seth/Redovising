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

// Guide i samma serie som /kassasystem/zettle och /kassasystem/shopify, se
// src/components/GuideDelar.tsx. I appen heter sidan "Bank & kopplingar".

const TITEL = 'Koppla din bank | Enkla Bokslut';
const BESKRIVNING =
  'Så kopplar du ditt bankkonto till Enkla Bokslut, steg för steg. Transaktionerna hämtas automatiskt varje morgon via Enable Banking. Vi får bara läsa och kan aldrig flytta pengar.';
const URL = 'https://enklabokslut.se/bankkoppling';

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
    title: 'Öppna Bank & kopplingar och klicka på "Koppla bank"',
    body: 'Under Bank & kopplingar i sidomenyn hittar du allt du kan koppla: kassa, webbutik och bank.',
  },
  {
    title: 'Välj din bank och kontotyp',
    body: 'Välj din bank i listan och om det gäller ett företagskonto eller ett privatkonto. Klicka sedan på "Fortsätt till banken".',
  },
  {
    title: 'Godkänn hos banken',
    body: 'Du skickas vidare till din bank. Logga in som vanligt, till exempel med BankID, och välj vilka konton vi får läsa.',
    trygg: 'Vi får bara läsa. Vi kan aldrig flytta pengar, göra betalningar eller ändra något hos din bank.',
  },
  {
    title: 'Klart, transaktionerna hämtas direkt',
    body: 'När du kommer tillbaka hämtar vi kontots transaktioner. Efter det hämtas nya automatiskt varje morgon.',
  },
];

const hamtas = [
  'Alla bokförda transaktioner på kontot',
  'Datum, belopp och motpart för varje transaktion',
  'Flera banker och konton, om du har det',
];

const braAttVeta: GuideFakta[] = [
  {
    title: 'Hur långt bakåt vi kommer',
    body: 'Det beror på banken. Många banker lämnar ut de senaste 90 dagarna vid första kopplingen, andra mer.',
    icon: ikoner.bakat,
  },
  {
    title: 'Hämta om när du vill',
    body: 'Du ser de senaste transaktionerna under Bank & kopplingar och kan när som helst hämta om manuellt.',
    icon: ikoner.hamtaOm,
  },
  {
    title: 'Förnya ungefär två gånger per år',
    body: 'Enligt EU:s regler gäller ett bankmedgivande i högst 180 dagar, hos vissa banker kortare. När det gått ut står det "Behöver kopplas om" under Bank & kopplingar. Då godkänner du bara igen med BankID, och vi fortsätter på samma konto där vi slutade.',
    icon: ikoner.kalender,
  },
];

export default function BankkopplingGuidePage() {
  return (
    <div className="bg-white">
      <GuideHero
        titel="Koppla din bank"
        ingress="Koppla ditt bankkonto till Enkla Bokslut så slipper du ta ut kontoutdrag. Kopplingen går via Enable Banking, en licensierad tjänst för säker bankdata inom EU, och fungerar med de flesta svenska banker."
      />
      <GuideStegLista
        steg={steg}
        ingress="Kontots transaktioner hämtas automatiskt, varje dag. Så här kopplar du i appen."
      />
      <GuideInnehall
        rubrik="Det här hämtar vi"
        ingress="Från de konton du har valt hos banken."
        rader={hamtas}
      />
      <GuideBraAttVeta fakta={braAttVeta} />
      <GuideAvslut
        rubrik="Redo att koppla din bank?"
        fler={[
          { href: '/kassasystem/zettle', text: 'Så kopplar du Zettle' },
          { href: '/kassasystem/shopify', text: 'Så kopplar du Shopify' },
        ]}
      />
    </div>
  );
}
