'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { packages } from '@/data/packages';
import { useAuth } from '@/contexts/AuthContext';
import AdFunnel from '@/components/AdFunnel';
import { BRAND } from '@/components/Logo';
import { BildSektion, Svang } from '@/components/BildSektion';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { Arspris } from '@/components/Arspris';
import { trackLeadConversion } from '@/lib/google-ads';

// Marinblått bär sidan. Färgen kommer från ljusa ytor (himmel, mint), gröna
// bockar för det som ingår och klarblått för länkar — ingen skrikig accent.
const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;
const SKY = BRAND.sky;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;
const ERROR = '#b42318';

const monthlyFeatures = [
  'Samma låga kostnad varje månad',
  'Mejla in dina underlag',
  'Bokföring, bokslut och deklaration ingår',
  'Vi lämnar in till Skatteverket',
  'Automatisk månadsbetalning',
  'Ingen bindningstid',
];

const yearlyFeatures = [
  'Betala en gång för hela året',
  'Slipp månadsfakturor',
  'Mejla bara in dina underlag',
  'Bokföring, bokslut och deklaration ingår',
  'Vi lämnar in till Skatteverket',
  'Allt klart med en enda betalning',
];

interface Countdown { days: number; hours: number; minutes: number; seconds: number; }

function useFakeCountdown(): Countdown | null {
  const [value, setValue] = useState<Countdown | null>(null);
  useEffect(() => {
    // Deadline = end of day, 7 days from now (23:59:59)
    const deadline = new Date();
    deadline.setDate(deadline.getDate() + 7);
    deadline.setHours(23, 59, 59, 999);

    const update = () => {
      const diff = Math.max(deadline.getTime() - Date.now(), 0);
      setValue({
        days: Math.floor(diff / 86400000),
        hours: Math.floor((diff % 86400000) / 3600000),
        minutes: Math.floor((diff % 3600000) / 60000),
        seconds: Math.floor((diff % 60000) / 1000),
      });
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, []);
  return value;
}


// Svaren är vanlig text så att de också kan gå ut som FAQPage-data till
// sökmotorer. Tomrad (\n\n) delar ett svar i stycken.
const landingFaqItems: { q: string; a: string }[] = [
  {
    q: 'Vem passar Enkla Bokslut för?',
    a: 'Enkla Bokslut är till för dig som driver enskild firma utan anställda och omsätter upp till 3 miljoner kronor om året.\n\nVi kan tyvärr inte hjälpa företag med anställda eller verksamheter med särskilt komplexa skatte- och momsregler, till exempel skogs- och lantbruk eller taxi.',
  },
  {
    q: 'Behöver jag kunna bokföring?',
    a: 'Nej. Du skickar in dina kvitton och fakturor, så bokför vi dem åt dig. Rätt konton och rätt moms är vårt jobb, och är något oklart frågar vi dig.',
  },
  {
    q: 'Hur skickar jag in mina underlag?',
    a: 'Du mejlar dem till oss när det passar dig. Ett foto med mobilen eller en PDF räcker.\n\nHar du kassasystem från Zettle eller Shopify kan du koppla det till oss, så kommer försäljningen in av sig själv.',
  },
  {
    q: 'Vad kostar det?',
    a: baraArsbetalning()
      ? '399 kr i månaden exklusive moms. För 2026 finns bara årsbetalning, så du betalar för årets alla tolv månader på en gång: 4 788 kr för hela året. Allt ingår: löpande bokföring, moms, årsbokslut, NE-bilaga och deklaration.\n\nDu betalar inget i förskott. Fakturan kommer först när bokslutet och deklarationen är klara.'
      : '399 kr i månaden exklusive moms, eller 4 788 kr för hela året. Allt ingår: löpande bokföring, moms, årsbokslut, NE-bilaga och deklaration.\n\nBetalar du årsvis faktureras du först när bokslutet och deklarationen är klara.',
  },
  {
    q: 'Hur kan det vara så billigt?',
    a: 'Vi gör bara en sak: bokföring och bokslut för enskilda firmor som följer de förenklade reglerna. Därför kan vi standardisera arbetet och automatisera moment som annars görs för hand.\n\nAll bokföring och varje deklaration granskas ändå av en redovisningskonsult innan något skickas till Skatteverket.',
  },
  {
    q: 'Följer ni reglerna?',
    a: 'Ja. Vi följer reglerna för förenklat årsbokslut (K1), som gäller enskilda firmor med en omsättning på högst 3 miljoner kronor. Alla våra kunder omfattas av just de reglerna, så det är dem vi kan bäst.',
  },
  {
    q: 'Vad händer vid årets slut?',
    a: 'Vi hör av oss och ber om de sista uppgifterna som behövs för bokslutet. Sedan gör vi årsbokslutet, NE-bilagan och din deklaration och lämnar in allt till Skatteverket.',
  },
  {
    q: 'Kan jag avsluta när jag vill?',
    a: 'Ja. Det finns ingen bindningstid, så du kan avsluta när du vill.',
  },
];

function LandingFaq() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: landingFaqItems.map((item) => ({
              '@type': 'Question',
              name: item.q,
              acceptedAnswer: { '@type': 'Answer', text: item.a.replace(/\n\n/g, ' ') },
            })),
          }),
        }}
      />
      <ul className="border-t border-slate-200">
        {landingFaqItems.map((item, i) => {
          const isOpen = open === i;
          return (
            <li key={item.q} className="border-b border-slate-200">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : i)}
                aria-expanded={isOpen}
                aria-controls={`faq-svar-${i}`}
                className="group w-full flex items-center justify-between gap-6 py-5 sm:py-6 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2a72b5] focus-visible:ring-offset-2 rounded-sm"
              >
                <span className="text-[17px] sm:text-lg font-semibold leading-snug transition-colors group-hover:text-[#2a72b5]" style={{ color: isOpen ? BLUE : NAV_BG }}>
                  {item.q}
                </span>
                <span
                  className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-colors duration-200"
                  style={{ backgroundColor: isOpen ? NAV_BG : SKY_SURFACE, color: isOpen ? '#ffffff' : NAV_BG }}
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-45' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </button>
              <div
                id={`faq-svar-${i}`}
                className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
              >
                <div className="overflow-hidden">
                  <div className="pb-6 pr-12 space-y-3 max-w-[62ch]">
                    {item.a.split('\n\n').map((stycke) => (
                      <p key={stycke} className="text-slate-600 text-[15px] sm:text-base leading-relaxed">{stycke}</p>
                    ))}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function HomeContactSection() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSendError('');
    try {
      const res = await fetch('/api/valkommen-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // contactMethod 'email': kontaktformuläret lovar alltid ett mejl,
        // aldrig ett samtal — bekräftelsemejlet ska säga samma sak.
        body: JSON.stringify({ name, email, phone, notes, contactMethod: 'email', ref: 'hemsida-kontakt' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Något gick fel');
      trackLeadConversion();
      setSent(true);
    } catch (err: any) {
      setSendError(err.message || 'Något gick fel. Försök igen.');
    } finally {
      setSending(false);
    }
  };

  return (
    <BildSektion
      id="kontakta-oss"
      side="right"
      bg={SKY_SURFACE}
      src="/bilder/kontakt-glasogon-hd.jpg"
      alt="Kvinna med glasögon som sitter vid datorn och ler"
      position="62% 30%"
    >
      <div>
        <h2 className="text-3xl sm:text-4xl font-extrabold mb-4 leading-tight" style={{ color: NAV_BG }}>
          Har du frågor eller är intresserad?
        </h2>
        <p className="text-slate-600 text-base leading-relaxed mb-8 max-w-xl">
          Lämna dina uppgifter så får du ett mejl direkt med hur allt fungerar och vad det kostar. Skriv din fråga i fältet, så står svaret i mejlet.
        </p>

        <div className="rounded-2xl p-6 sm:p-9 bg-white shadow-[0_8px_30px_rgba(10,35,61,0.08)]">
          {sent ? (
            <div className="text-center py-8">
              <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: '#ECFDF5' }}>
                <svg className="w-7 h-7 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h3 className="text-xl font-extrabold mb-2" style={{ color: NAV_BG }}>Tack{name ? `, ${name.split(' ')[0]}` : ''}!</h3>
              <p className="text-slate-600 text-sm mb-5">
                Mejlet är på väg till dig.
              </p>

              <div className="flex items-start gap-3 text-left rounded-xl px-4 py-3.5 mb-6 bg-white border border-slate-200">
                <span
                  className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: `${NAV_BG}14`, color: NAV_BG }}
                >
                  {/* Bara det som redan har hänt: mejlet skickas direkt av
                      servern. Inget "vi hör av oss" — se valkommen-lead. */}
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </span>
                <p className="text-sm leading-relaxed" style={{ color: NAV_BG }}>
                  Vi har skickat ett mejl till <span className="font-semibold break-all">{email}</span> med hur allt fungerar, vad det kostar och en länk för att skapa ditt konto.
                  <span className="block text-xs mt-1.5 text-slate-500">Ser du det inte inom några minuter, kolla skräpposten.</span>
                </p>
              </div>

              <button
                onClick={() => { setSent(false); setName(''); setEmail(''); setPhone(''); setNotes(''); }}
                className="text-sm font-semibold hover:underline"
                style={{ color: BLUE }}
              >
                Skicka ett nytt meddelande
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {[
                { id: 'kontakt-namn', label: 'Namn', value: name, set: setName, type: 'text', autoComplete: 'name' },
                { id: 'kontakt-epost', label: 'E-post', value: email, set: setEmail, type: 'email', autoComplete: 'email' },
              ].map((f) => (
                <div key={f.label}>
                  <label htmlFor={f.id} className="block text-sm font-semibold mb-1.5 text-slate-600">{f.label}</label>
                  <input
                    id={f.id}
                    type={f.type}
                    value={f.value}
                    required
                    autoComplete={f.autoComplete}
                    onChange={(e) => f.set(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-300"
                    style={{ color: NAV_BG }}
                  />
                </div>
              ))}

              <div>
                <label htmlFor="kontakt-telefon" className="flex items-center gap-1.5 text-sm font-semibold mb-1.5 text-slate-600">
                  Telefon
                  <span className="font-normal text-slate-500">· Frivilligt</span>
                </label>
                <input
                  id="kontakt-telefon"
                  type="tel"
                  value={phone}
                  autoComplete="tel"
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-300"
                  style={{ color: NAV_BG }}
                />
              </div>

              <div>
                <label htmlFor="kontakt-anteckningar" className="flex items-center gap-1.5 text-sm font-semibold mb-1.5 text-slate-600">
                  Har du en fråga?
                  <span className="font-normal text-slate-500">· Frivilligt, svaret står i mejlet</span>
                </label>
                <textarea
                  id="kontakt-anteckningar"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="T.ex. Jag har en webbshop, funkar det?"
                  className="w-full px-4 py-3 rounded-xl text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-300 resize-none"
                  style={{ color: NAV_BG }}
                />
              </div>

              {sendError && <p className="text-sm text-center pt-1" style={{ color: ERROR }}>{sendError}</p>}

              <button
                type="submit"
                disabled={sending}
                className="w-full py-4 rounded-xl font-bold text-white text-[15px] transition-all duration-200 hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: NAV_BG, boxShadow: `0 10px 24px ${NAV_BG}40` }}
              >
                {sending ? 'Skickar…' : 'Skicka mejlet till mig'}
              </button>

              <p className="text-center text-xs text-slate-500 pt-1">
                Ingen betalning nu · Ingen bindningstid
              </p>
            </form>
          )}
        </div>
      </div>
    </BildSektion>
  );
}

export default function Home() {
  const { user, loading } = useAuth();
  // Fram till och med april finns bara årsbetalning — då visas ingen växel.
  const endastAr = baraArsbetalning();
  const [billing, setBilling] = useState<'monthly' | 'yearly'>(endastAr ? 'yearly' : 'monthly');
  const [showBrevPopup, setShowBrevPopup] = useState(false);
  const [showFbPopup, setShowFbPopup] = useState(false);
  const [showOrganicPopup, setShowOrganicPopup] = useState(false);
  // Popupen som besökaren själv öppnar med "Kom igång" i hero:n. Samma flöde som
  // de automatiska, men utan kroken — den har de redan läst på sidan.
  const [showHeroPopup, setShowHeroPopup] = useState(false);
  const [brevRef, setBrevRef] = useState<string | null>(null);
  const [fbRef, setFbRef] = useState<string | null>(null);
  const [popupVisitId, setPopupVisitId] = useState<number | null>(null);
  const fakeCountdown = useFakeCountdown();

  // Meta Pixel: landningssidan räknas som en produktvisning för årspaketet.
  // Bas-pixeln (init + PageView) laddas statiskt i layout.tsx.
  useEffect(() => {
    window.fbq?.('track', 'ViewContent', {
      value: 4788,
      currency: 'SEK',
      content_ids: '1',
    });
  }, []);

  // Log QR-code and ad landings (?ref=brev-a, ?ref=fb-pris).
  // Once per browser session, per code.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref');

    // Lokalt visas popupen alltid, så den går att testa om och om igen utan att
    // rensa localStorage. Gränsen går vid NODE_ENV och inte vid en bortkommenterad
    // rad — testläget kan därför aldrig följa med till produktion.
    const alwaysShow = process.env.NODE_ENV === 'development';

    // The popup owns the visitor's first impression — the cookie banner would
    // bury its CTA on mobile if both fought for the bottom of the screen at
    // once. So the popup shows immediately, and CookieConsent (which flags
    // itself as pending via window.__popupPending) waits until the popup is
    // dismissed before appearing. See CookieConsent.tsx.

    if (!ref) {
      // På mobil öppnas ingen popup av sig själv (2026-12-19). 95 % av
      // mobilbesökarna lämnade på den första rutan: de klickade på en annons
      // och fick en ruta i stället för sidan. Sidan har en fast knapp i
      // nederkant som öppnar samma flöde när besökaren själv vill.
      if (window.matchMedia('(max-width: 640px)').matches) return;

      // No ref at all — a direct/organic visit to enklabokslut.se. Show the
      // exact same ad funnel as ?ref=fb-pris (same hook image and copy),
      // minus the "Du kom hit via vår annons" pill since there's no ad.
      const wantsOrganic = alwaysShow || !localStorage.getItem('organicPopupDismissed');
      if (!wantsOrganic) return;

      window.__popupPending = true;

      // Log this popup impression so we can see how far organic visitors get.
      fetch('/api/qr-track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'organic', stage: 'hook' }),
      })
        .then((r) => r.json())
        .then((data) => setPopupVisitId(data.id ?? null))
        .catch(() => {});

      const popupTimer = setTimeout(() => setShowOrganicPopup(true), 600);
      return () => clearTimeout(popupTimer);
    }

    const code = ref.toLowerCase();

    // Visitors from a physical letter (QR-code) get a popup tailored to
    // "passar det min enskilda firma?"; visitors from a Facebook ad get the
    // ad's next frame. Each is shown once per browser.
    const wantsBrev = code.startsWith('brev-') && (alwaysShow || !localStorage.getItem('brevPopupDismissed'));
    const wantsFb = code.startsWith('fb-') && (alwaysShow || !localStorage.getItem('fbPopupDismissed'));

    const key = `qrTracked_${ref}`;
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      // Stage is only set when the popup will actually be shown — a code that
      // was already dismissed still logs a raw landing, just without a stage.
      fetch('/api/qr-track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref, stage: (wantsBrev || wantsFb) ? 'hook' : undefined }),
      })
        .then((r) => r.json())
        .then((data) => { if (wantsBrev || wantsFb) setPopupVisitId(data.id ?? null); })
        .catch(() => {});
    }

    if (!wantsBrev && !wantsFb) return;
    if (wantsBrev) setBrevRef(code);
    if (wantsFb) setFbRef(code);

    window.__popupPending = true;

    const popupTimer = setTimeout(() => {
      if (wantsFb) setShowFbPopup(true);
      else setShowBrevPopup(true);
    }, 600);

    return () => clearTimeout(popupTimer);
  }, []);

  // Lås sidan bakom popupen. overflow:hidden på body räcker inte i iOS
  // Safari — den scrollar vidare ändå. position:fixed gör det, men nollställer
  // scrollpositionen, så den sparas och återställs när popupen stängs.
  const popupOpen = showBrevPopup || showFbPopup || showOrganicPopup || showHeroPopup;
  useEffect(() => {
    if (!popupOpen) return;

    const scrollY = window.scrollY;
    const { body } = document;
    const prev = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
    };

    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.width = '100%';
    body.style.overflow = 'hidden';

    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [popupOpen]);

  // Popup is done (closed or completed) — let the cookie banner take the
  // bottom of the screen now.
  const releaseCookieBanner = () => {
    window.__popupPending = false;
    window.dispatchEvent(new Event('popup-resolved'));
  };

  const dismissBrevPopup = () => {
    setShowBrevPopup(false);
    try { localStorage.setItem('brevPopupDismissed', '1'); } catch {}
    releaseCookieBanner();
  };

  const dismissFbPopup = () => {
    setShowFbPopup(false);
    try { localStorage.setItem('fbPopupDismissed', '1'); } catch {}
    releaseCookieBanner();
  };

  const dismissOrganicPopup = () => {
    setShowOrganicPopup(false);
    try { localStorage.setItem('organicPopupDismissed', '1'); } catch {}
    releaseCookieBanner();
  };

  // Ingen dismissed-flagga här: besökaren bad om popupen och ska kunna öppna den
  // igen direkt efteråt.
  const dismissHeroPopup = () => setShowHeroPopup(false);

  // "Kom igång" i hero:n och den fasta knappen på mobil öppnar samma flöde.
  // Besöket loggas som 'knapp' i qr_visits, så att det går att se hur långt de
  // som själva valt att börja kommer — skilt från den automatiska popupen.
  const openStartPopup = () => {
    setShowHeroPopup(true);
    fetch('/api/qr-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'knapp', stage: 'questions' }),
    })
      .then((r) => r.json())
      .then((data) => setPopupVisitId(data.id ?? null))
      .catch(() => {});
  };

  // Den fasta knappen på mobil syns först när hero:ns egen knapp scrollats ur bild.
  const [showStickyCta, setShowStickyCta] = useState(false);
  useEffect(() => {
    const onScroll = () => setShowStickyCta(window.scrollY > 520);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      const hasSeenPopup = sessionStorage.getItem('hasSeenInfoPopup');
      if (!hasSeenPopup) {
        let variant = sessionStorage.getItem('popupVariant');
        if (!variant) {
          variant = 'no-popup';
          sessionStorage.setItem('popupVariant', variant);
          let sessionId = sessionStorage.getItem('analyticsSessionId');
          if (!sessionId) { sessionId = `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`; sessionStorage.setItem('analyticsSessionId', sessionId); }
          fetch('/api/analytics/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ step: `ab_popup_${variant}`, sessionId }),
          }).catch(() => {});
        }
      }
    }
  }, [loading, user]);

  return (
    <>
      {/* Sidan är en klientkomponent och kan inte exportera metadata; React lyfter taggen till <head>. */}
      <link rel="canonical" href="https://enklabokslut.se" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "ProfessionalService",
            "name": "Enkla Bokslut",
            "description": "Professionell årsredovisning och bokslut för enskilda firmor.",
            "url": "https://enklabokslut.se",
            "priceRange": "399 kr/mån",
            "areaServed": { "@type": "Country", "name": "Sverige" },
            "founder": { "@type": "Person", "name": "Erik Seth" },
          })
        }}
      />

      {/* ══════════════════════════════════════════
          HERO
          Fotot fyller hela heron och den mörkblå ytan ligger över dess
          vänstra del, med en svängd kant in mot fotot. Bilden är tagen med
          tom vägg till vänster just för det. På mobil hamnar fotot under
          texten och kanten försvinner.
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden flex flex-col lg:block lg:h-[500px] xl:h-[540px]" style={{ backgroundColor: NAV_BG }}>
        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-10 sm:pt-14 sm:pb-12 lg:pt-[72px] xl:pt-20 lg:pb-0">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />

          <h1 className="text-[34px] sm:text-[44px] lg:text-[46px] xl:text-[54px] font-bold leading-[1.1] tracking-[-0.02em] text-white">
            Bokföring och bokslut<br className="hidden sm:block" /> för enskild firma.
          </h1>

          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[18px] xl:text-[20px] leading-relaxed text-white/85 max-w-[30rem] xl:max-w-[34rem]">
            Vi sköter din löpande bokföring, ditt årsbokslut och din deklaration – enkelt, tryggt och till fast pris.
          </p>

          <div className="flex flex-row gap-3 mt-8 lg:mt-9">
            <button
              type="button"
              onClick={openStartPopup}
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-8 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
              style={{ backgroundColor: ACCENT, color: NAV_BG }}
            >
              Kom igång
            </button>
            <a
              href="#tjansten"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-7 rounded-lg border-2 border-white/80 text-white text-[16px] font-semibold transition-colors duration-200 hover:bg-white/10"
            >
              Se vad som ingår
            </a>
          </div>
        </div>

        {/* Fotot: under texten på mobil, högra delen av heron från lg, med
            den mörkblå svängda kanten över sin vänstra sida. Fotot sitter
            bara i högra delen så att personen aldrig hamnar under kanten. */}
        <div className="relative h-[280px] sm:h-[380px] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[56%]">
          <Image
            src="/bilder/hero-laptop-hd.jpg"
            alt="Företagare som arbetar vid datorn"
            fill
            priority
            // Rutan är högre än bildens format, så bilden skalas efter höjden
            // och behöver vara bredare än rutan: på dator hela originalet.
            sizes="(min-width: 1024px) 1672px, (min-width: 640px) 100vw, 140vw"
            quality={90}
            className="object-cover object-[78%_30%] lg:object-[85%_30%]"
          />
          <Svang color={NAV_BG} className="hidden lg:block w-[30%]" />
        </div>
      </section>

      {/* ══════════════════════════════════════════
          FÖRTROENDERAD
      ══════════════════════════════════════════ */}
      <section style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-0">
          {[
            {
              title: 'Fast pris',
              desc: endastAr ? 'Allt ingår för 399 kr/mån. För 2026 betalas det årsvis.' : 'Allt ingår för 399 kr/mån.',
              icon: (
                <svg viewBox="0 0 24 24" className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <ellipse cx="12" cy="5" rx="8" ry="3" />
                  <path d="M4 5v3.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
                  <path d="M4 8.5V12c0 1.66 3.58 3 8 3s8-1.34 8-3V8.5" />
                  <path d="M4 12v3.5c0 1.66 3.58 3 8 3s8-1.34 8-3V12" />
                  <path d="M4 15.5V19c0 1.66 3.58 3 8 3s8-1.34 8-3v-3.5" />
                </svg>
              ),
            },
            {
              title: 'Trygg och säker',
              desc: 'Redovisning med mänsklig kontroll.',
              icon: (
                <svg viewBox="0 0 22 24" className="w-9 h-10" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 1.5l8.5 3.2v6.6c0 5.3-3.6 9.2-8.5 10.9-4.9-1.7-8.5-5.6-8.5-10.9V4.7z" />
                  <path d="M7.2 12.1l2.6 2.6 5-5.2" />
                </svg>
              ),
            },
            {
              title: 'För enskild firma',
              desc: 'Specialister på just din företagsform.',
              icon: (
                <svg viewBox="0 0 26 24" className="w-11 h-10" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.5 9L4.5 2.5h17l2 6.5" />
                  <path d="M2.5 9a3.5 3.5 0 0 0 7 0a3.5 3.5 0 0 0 7 0a3.5 3.5 0 0 0 7 0" />
                  <path d="M9.5 9l.8-6.5M16.5 9l-.8-6.5" />
                  <path d="M4.5 12v9.5h17V12" />
                  <path d="M10.5 21.5v-6h5v6" />
                </svg>
              ),
            },
          ].map((item, i) => (
            <div
              key={item.title}
              className={`flex items-center gap-4 lg:flex-1 ${i > 0 ? 'lg:border-l lg:pl-8 xl:pl-12' : ''}`}
              style={{ borderColor: '#c6cfdc' }}
            >
              <span className="flex-shrink-0 flex justify-center w-11" style={{ color: '#0c2340' }}>{item.icon}</span>
              <div>
                <p className="text-[17px] xl:text-[18px] leading-tight font-bold" style={{ color: '#10273f' }}>{item.title}</p>
                <p className="text-[14px] xl:text-[15px] leading-snug mt-1" style={{ color: '#1b2f45' }}>{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ══════════════════════════════════════════
          DET HÄR INGÅR
          Hit pekar "Se vad som ingår" i heron och "Tjänsten" i menyn. Till
          vänster priset, som följer med när man skrollar på dator; till höger
          det abonnemanget täcker.
      ══════════════════════════════════════════ */}
      <section id="tjansten" className="py-20 sm:py-24 bg-white scroll-mt-16 lg:scroll-mt-[72px]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-12 lg:gap-20">
          <div className="lg:sticky lg:top-28 self-start">
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Det här ingår
            </h2>
            <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
              Ett abonnemang som täcker allt en enskild firma behöver under året – utan paket, tillval eller timarvoden.
            </p>

            <div className="mt-8 rounded-2xl p-7" style={{ backgroundColor: SKY_SURFACE }}>
              <p className="flex items-baseline gap-2" style={{ color: NAV_BG }}>
                <span className="text-5xl font-extrabold tracking-tight">{packages[0].price}</span>
                <span className="text-base font-semibold">kr/mån</span>
              </p>
              <p className="mt-2 text-sm text-slate-600">
                {endastAr
                  ? <>Exkl. moms. För 2026 finns bara årsbetalning: {packages[0].yearlyPrice.toLocaleString('sv')} kr för hela året.</>
                  : <>Exkl. moms. Eller {packages[0].yearlyPrice.toLocaleString('sv')} kr per år. Ingen bindningstid.</>}
              </p>
              <a
                href="#packages"
                className="mt-6 inline-flex items-center justify-center h-12 px-7 rounded-lg font-bold text-white transition-colors duration-200 hover:bg-[#123250]"
                style={{ backgroundColor: NAV_BG }}
              >
                Se pris och kom igång
              </a>
            </div>
          </div>

          <ul className="grid sm:grid-cols-2 gap-x-10 gap-y-10">
            {[
              {
                title: 'Löpande bokföring',
                desc: 'Vi bokför dina kvitton och fakturor löpande under året, så att bokföringen alltid är uppdaterad.',
                icon: <><path d="M4 19V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M8 9h8M8 13h8M8 17h5" /></>,
              },
              {
                title: 'Momsdeklaration',
                desc: 'Vi räknar ut momsen och gör momsdeklarationen åt dig, i tid till varje deadline.',
                icon: <><path d="M19 5L5 19" /><circle cx="7" cy="7" r="2.5" /><circle cx="17" cy="17" r="2.5" /></>,
              },
              {
                title: 'Årsbokslut',
                desc: 'Ett förenklat årsbokslut enligt reglerna för enskilda firmor när året är slut.',
                icon: <><rect x="4" y="5" width="16" height="15" rx="1.5" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
              },
              {
                title: 'NE-bilaga och deklaration',
                desc: 'Vi fyller i NE-bilagan och gör din inkomstdeklaration klar.',
                icon: <><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" /><path d="M14 3v4h4M9 13h6M9 17h4" /></>,
              },
              {
                title: 'Inlämning till Skatteverket',
                desc: 'Vi skickar in alla dokument till Skatteverket. Du behöver inte göra något själv.',
                icon: <><path d="M3 10l9-6 9 6" /><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></>,
              },
              {
                title: 'Granskat av redovisningskonsult',
                desc: 'All bokföring och varje deklaration kontrolleras innan något skickas in.',
                icon: <><path d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z" /><path d="M8.8 12.2l2.2 2.2 4.3-4.5" /></>,
              },
            ].map((item) => (
              <li key={item.title} className="flex gap-4">
                <span
                  className="flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center"
                  style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {item.icon}
                  </svg>
                </span>
                <div>
                  <h3 className="text-[17px] font-bold" style={{ color: NAV_BG }}>{item.title}</h3>
                  <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{item.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          SÅ GÅR DET TILL
          Ersätter den gamla processbilden (Processbild2.png) med samma steg
          som text, hopslagna från sex till fyra.
      ══════════════════════════════════════════ */}
      <BildSektion
        id="hur-det-fungerar"
        side="right"
        bg={SKY_SURFACE}
        src="/bilder/sa-fungerar-papper-hd.jpg"
        alt="Företagare som går igenom papper och kvitton vid skrivbordet"
        position="72% 30%"
      >
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Så går det till
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          Du skickar in underlagen. Resten sköter vi – från första kvittot till deklarationen hos Skatteverket.
        </p>
        <ol className="mt-9 space-y-6">
          {[
            { title: 'Skicka in dina underlag', desc: 'Mejla kvitton, fakturor och andra underlag till oss när det passar dig.' },
            { title: 'Vi går igenom och bokför', desc: 'Vi kontrollerar och bokför underlagen löpande och frågar dig om något är oklart.' },
            { title: 'Moms, bokslut och NE-bilaga', desc: 'Vi gör din momsdeklaration och, när året är slut, ditt årsbokslut och din NE-bilaga.' },
            { title: 'Vi lämnar in till Skatteverket', desc: 'Inkomstdeklarationen skickar vi också. Du behöver inte göra något mer.' },
          ].map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span
                className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-bold text-white"
                style={{ backgroundColor: NAV_BG }}
              >
                {i + 1}
              </span>
              <div className="pt-1">
                <p className="font-bold text-[17px]" style={{ color: NAV_BG }}>{step.title}</p>
                <p className="text-slate-600 text-[15px] leading-relaxed mt-1">{step.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </BildSektion>

      {/* ══════════════════════════════════════════
          BRANSCHER
          Bilder på olika sorters enskilda firmor så att besökaren känner igen
          sig. Det är illustrationsbilder, inte kunder: texten påstår inget om
          vilka som är kunder.
      ══════════════════════════════════════════ */}
      <section className="pt-16 pb-16 sm:pt-20 sm:pb-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-9 sm:mb-10">
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Du sköter jobbet. Vi sköter bokföringen.
            </h2>
            <p className="mt-4 max-w-2xl text-slate-600 text-base sm:text-lg leading-relaxed">
              Snickare, caféägare, elektriker och butiksägare – vi tar hand om bokföringen åt enskilda firmor i de flesta branscher, så att du kan lägga tiden på det du är bra på.
            </p>
          </div>

          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-6 lg:gap-x-5">
            {[
              { slug: 'snickare-rutig', label: 'Snickare', alt: 'Snickare i rutig skjorta som sågar en bräda på ett bygge' },
              { slug: 'cafe', label: 'Café', alt: 'Caféägare som skummar mjölk vid espressomaskinen' },
              { slug: 'elektriker-gul', label: 'Elektriker', alt: 'Elektriker som kopplar i ett elskåp' },
              { slug: 'florist-gron', label: 'Florist', alt: 'Florist som binder en bukett med rosa blommor' },
              { slug: 'butik', label: 'Butik', alt: 'Butiksägare i förkläde vid datorn i sin klädbutik' },
              { slug: 'bilverkstad', label: 'Bilverkstad', alt: 'Bilmekaniker som arbetar under motorhuven' },
            ].map((b) => (
              <li key={b.slug}>
                <div className="relative aspect-square sm:aspect-[4/5] rounded-xl overflow-hidden bg-slate-100">
                  <Image
                    src={`/bilder/bransch-${b.slug}-hd.jpg`}
                    alt={b.alt}
                    fill
                    sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw"
                    quality={90}
                    className="object-cover object-top"
                  />
                </div>
                <p className="mt-3 text-[15px] font-semibold" style={{ color: NAV_BG }}>{b.label}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          PACKAGES
      ══════════════════════════════════════════ */}
      <section className="py-20 sm:py-24" style={{ backgroundColor: SKY_SURFACE }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-start">

            {/* Left: value proposition */}
            <div>
              <h2 className="text-3xl sm:text-4xl font-extrabold mb-5 leading-tight" style={{ color: NAV_BG }}>
                Ett abonnemang. Allt ingår.
              </h2>
              <p className="text-slate-600 text-base leading-relaxed mb-8">
                Vi tror att bokföring ska vara enkelt. Därför har vi bara ett abonnemang – utan paket, tillval eller dolda kostnader.<br />Du mejlar in dina underlag, vi sköter resten.
              </p>

              <div className="space-y-4 mb-10">
                {[
                  { title: 'Mejla bara in dina underlag', desc: 'Inga krångliga program eller avancerade bokföringskunskaper.' },
                  { title: 'Fast pris', desc: 'Allt ingår. Löpande bokföring, moms, årsbokslut och deklaration.' },
                  { title: 'Ingen bindningstid', desc: 'Du bestämmer själv hur länge du vill vara kund.' },
                  { title: 'Byggt för enskilda firmor', desc: 'Vi gör en sak – och vi gör den riktigt bra.' },
                  { title: 'Lågt pris av en anledning', desc: 'Enkel process, automatisering och bara det som behövs!' },
                ].map((item) => (
                  <div key={item.title} className="flex gap-4">
                    <div className="w-6 h-6 rounded-full flex-shrink-0 mt-0.5 flex items-center justify-center" style={{ backgroundColor: MINT_SURFACE }}>
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: GREEN }}>
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <div>
                      <p className="font-semibold text-[15px]" style={{ color: NAV_BG }}>{item.title}</p>
                      <p className="text-slate-600 text-sm">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>

              <Link
                href="/boka-mote"
                className="inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4 decoration-1 hover:decoration-2"
                style={{ color: BLUE }}
              >
                Har du frågor? Boka ett gratis möte
              </Link>
            </div>

            {/* Right: pricing card — matchar stilen på /skaffa.
                #packages sitter här och inte på hela sektionen: på mobil
                staplas kolumnerna, så ett ankare på sektionen landade ovanför
                säljtexten och besökaren såg aldrig prislappen. scroll-mt gör
                plats för den sticky navigeringen (72px). */}
            <div id="packages" className="w-full scroll-mt-24 lg:scroll-mt-28">
            {packages.map((pkg) => (
              <div key={pkg.id} className="w-full">

                {/* Card */}
                <div className="relative rounded-3xl overflow-hidden" style={{ backgroundColor: NAV_BG, boxShadow: `0 20px 48px ${NAV_BG}33` }}>
                  <div className="px-8 pt-6 pb-0">
                    <span className="px-3 py-1 text-xs font-bold rounded-full" style={{ backgroundColor: MINT_SURFACE, color: GREEN }}>
                      Allt ingår
                    </span>
                  </div>

                  <div className="p-8">
                    {/* Toggle (inuti kortet) — borta så länge bara årsbetalning gäller */}
                    {!endastAr && (
                    <div className="relative flex p-1 rounded-full mb-7" style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}>
                      <span
                        className="absolute top-1 bottom-1 rounded-full transition-all duration-300 ease-out"
                        style={{
                          backgroundColor: '#fff',
                          left: billing === 'yearly' ? '50%' : '0.25rem',
                          right: billing === 'yearly' ? '0.25rem' : '50%',
                        }}
                      />
                      <button
                        onClick={() => setBilling('monthly')}
                        className="relative z-10 flex-1 py-2 text-sm font-bold rounded-full transition-colors duration-200"
                        style={{ color: billing === 'yearly' ? 'rgba(255,255,255,0.6)' : NAV_BG }}
                      >
                        Månadsvis
                      </button>
                      <button
                        onClick={() => setBilling('yearly')}
                        className="relative z-10 flex-1 py-2 text-sm font-bold rounded-full transition-colors duration-200"
                        style={{ color: billing === 'yearly' ? NAV_BG : 'rgba(255,255,255,0.6)' }}
                      >
                        Årsvis
                      </button>
                    </div>
                    )}

                    {/* Price */}
                    <div className="mb-6 pb-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
                      {endastAr ? (
                        <>
                          <h3 className="text-xl font-bold mb-1 text-white">Årsabonnemang</h3>
                          <p className="text-sm mb-5 text-white/55">
                            Allt för hela året – bokföring, moms, bokslut och deklaration.
                          </p>
                          <Arspris manad={pkg.price} ar={pkg.yearlyPrice} accent={SKY} />
                        </>
                      ) : (
                      <>
                      <h3 className="text-xl font-bold mb-1 text-white">{billing === 'yearly' ? 'Årsvis' : 'Månadsvis'}</h3>
                      <p className="text-sm mb-5 text-white/55 min-h-[2.5rem]">
                        {billing === 'yearly'
                          ? 'Betala en gång och var klar för hela året — helt utan kostnad förrän jobbet är gjort.'
                          : 'Fördela kostnaden jämnt över året istället för att betala allt på en gång.'}
                      </p>
                      <div className="flex items-end gap-1.5">
                        <span key={billing} className="text-6xl font-extrabold text-white leading-none animate-[priceIn_0.3s_ease-out]">
                          {(billing === 'yearly' ? pkg.yearlyPrice : pkg.price).toLocaleString('sv')}
                        </span>
                        <div className="mb-1">
                          <p className="text-sm font-semibold" style={{ color: SKY }}>
                            {billing === 'yearly' ? 'kr/år' : 'kr/månad'}
                          </p>
                          <p className="text-xs text-white/40">(exkl. moms)</p>
                        </div>
                      </div>
                      </>
                      )}
                    </div>

                    {/* Billing-timing callout */}
                    <div
                      className="flex items-start gap-3 rounded-xl px-4 py-3.5 mb-6 transition-colors duration-300"
                      style={{ backgroundColor: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.14)' }}
                    >
                      <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="rgba(255,255,255,0.85)" strokeWidth={2}>
                        {billing === 'yearly' ? (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        ) : (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        )}
                      </svg>
                      <div>
                        <p className="text-sm font-bold text-white leading-snug">
                          {billing === 'yearly' ? 'Du betalar inget nu' : 'Automatisk månadsbetalning'}
                        </p>
                        <p className="text-xs text-white/60 leading-snug mt-0.5">
                          {billing === 'yearly'
                            ? (endastAr
                              ? `Hela årets ${pkg.yearlyPrice.toLocaleString('sv')} kr faktureras när bokslut och deklaration är färdigställda.`
                              : 'Faktureras först när bokslut och deklaration är färdigställda.')
                            : 'Dras automatiskt varje månad. Ingen bindningstid.'}
                        </p>
                      </div>
                    </div>

                    {/* Features */}
                    <ul className="space-y-3 mb-8">
                      {(billing === 'monthly' ? monthlyFeatures : yearlyFeatures).map((feature) => (
                        <li key={feature} className="flex items-start gap-3">
                          <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5" style={{ backgroundColor: GREEN }}>
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: '#ffffff' }}>
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                            </svg>
                          </div>
                          <span className="text-sm leading-relaxed text-white/80">{feature}</span>
                        </li>
                      ))}
                    </ul>

                    <Link
                      href={`/kvalificera?plan=${billing}`}
                      className="block w-full text-center font-bold py-4 rounded-xl transition-colors duration-200 text-[15px] bg-white hover:bg-[#eaf2f8]"
                      style={{ color: NAV_BG }}
                    >
                      Kom igång
                    </Link>

                    <p className="text-center text-xs text-white/60 mt-4">
                      {billing === 'yearly' ? 'Ingen betalning idag • Faktura efter färdigställt bokslut' : 'Ingen bindningstid • Avsluta när du vill'}
                    </p>
                  </div>
                </div>
              </div>
            ))}
            </div>

          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════
          VARFÖR SÅ BILLIGT
      ══════════════════════════════════════════ */}
      <BildSektion
        id="billigt"
        side="left"
        bg="#ffffff"
        src="/bilder/billigt-snickare-hd.jpg"
        alt="Snickare med hörselskydd som märker upp en bräda"
        position="18% 30%"
      >
        <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
          Hur kan EnklaBokslut vara så billiga?
        </h2>
        <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
          Lägre pris betyder inte lägre kvalitet. All bokföring och varje deklaration granskas av en redovisningskonsult innan något skickas till Skatteverket. Priset är lågt för att vi arbetar smartare.
        </p>
        <div className="mt-8 divide-y divide-[#c6cfdc] border-y border-[#c6cfdc]">
          {[
            {
              title: 'Förenklade regler ger lägre pris',
              desc: <>Enskilda firmor med en omsättning på högst 3 miljoner kronor får upprätta ett förenklat årsbokslut (<a href="https://www4.skatteverket.se/rattsligvagledning/edition/2025.3/3213.html" target="_blank" rel="noopener noreferrer" className="underline font-medium" style={{ color: BLUE }}>Skatteverket</a>). Vi har byggt hela arbetssättet kring de reglerna.</>,
            },
            {
              title: 'Smart teknik och standardiserade arbetssätt',
              desc: 'Vi automatiserar återkommande moment och arbetar efter genomtänkta processer, så att tiden går till att kontrollera att din redovisning blir rätt.',
            },
            {
              title: 'Specialiserade på en tydlig målgrupp',
              desc: 'Vi hjälper enskilda firmor vars redovisning går att standardisera – inte företag med anställda, omfattande lagerhantering eller annat som kräver mer individuell hantering.',
            },
          ].map((item) => (
            <div key={item.title} className="py-5">
              <h3 className="text-[17px] font-bold" style={{ color: NAV_BG }}>{item.title}</h3>
              <p className="mt-1.5 text-slate-600 text-[15px] leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </BildSektion>

      <HomeContactSection />

      {/* ══════════════════════════════════════════
          FAQ
          Ljus, i två kolumner: rubrik och "hittar du inte svaret?" till
          vänster (följer med när man skrollar på dator), frågorna till höger.
      ══════════════════════════════════════════ */}
      <section id="faq" className="py-20 sm:py-28 bg-white scroll-mt-16 lg:scroll-mt-[72px]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-10 lg:gap-20">
          <div className="lg:sticky lg:top-28 self-start">
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Vanliga frågor
            </h2>
            <p className="mt-4 text-slate-600 text-base sm:text-lg leading-relaxed">
              Om tjänsten, priset och hur det går till.
            </p>

            <div className="hidden lg:block mt-10 rounded-2xl p-7" style={{ backgroundColor: SKY_SURFACE }}>
              <p className="font-bold text-[17px]" style={{ color: NAV_BG }}>Hittar du inte svaret?</p>
              <p className="mt-2 text-slate-600 text-[15px] leading-relaxed">
                Skriv till oss, så svarar vi oftast inom en arbetsdag.
              </p>
              <a
                href="#kontakta-oss"
                className="mt-5 inline-flex items-center justify-center h-11 px-6 rounded-lg font-bold text-white text-[15px] transition-colors duration-200 hover:bg-[#123250]"
                style={{ backgroundColor: NAV_BG }}
              >
                Ställ en fråga
              </a>
            </div>
          </div>

          <div>
            <LandingFaq />
            <p className="lg:hidden mt-8 text-slate-600 text-[15px]">
              Hittar du inte svaret?{' '}
              <a href="#kontakta-oss" className="font-semibold underline underline-offset-4" style={{ color: BLUE }}>
                Ställ en fråga
              </a>
            </p>
          </div>
        </div>
      </section>

      {/* Fast knapp på mobil: sidan är ett dussin skärmar lång och hero:ns
          knapp är borta efter första scrollen. */}
      {!popupOpen && (
        <div
          className={`sm:hidden fixed inset-x-0 bottom-0 z-[90] px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white/95 backdrop-blur border-t border-slate-200 transition-transform duration-300 ${
            showStickyCta ? 'translate-y-0' : 'translate-y-full'
          }`}
          aria-hidden={!showStickyCta}
        >
          <button
            type="button"
            onClick={openStartPopup}
            tabIndex={showStickyCta ? 0 : -1}
            className="w-full h-12 rounded-lg text-[16px] font-bold"
            style={{ backgroundColor: NAV_BG, color: '#ffffff' }}
          >
            Kom igång – 399 kr/mån
          </button>
        </div>
      )}

      {/* ══════════════════════════════════════════
          BREV-, FACEBOOK- & ORGANISK POPUP — samma flöde (AdFunnel) för besökare
          från utskicksbrevets QR-kod (?ref=brev-*), Facebook-annonsen (?ref=fb-*)
          och de som bara skriver in enklabokslut.se utan någon ref alls.
          Bara "source" skiljer dem åt: pillens text/ikon säger brev eller annons,
          och syns inte alls för organiska besökare. Hela kvalificeringen bor i
          AdFunnel; besökaren skickas aldrig vidare till en egen sida.
      ══════════════════════════════════════════ */}
      {(showBrevPopup || showFbPopup || showOrganicPopup || showHeroPopup) && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Erbjudande från Enkla Bokslut"
        >
          {/* Overlayen fångar klicken utan att stänga: ett tryck bredvid
              popupen på mobil träffade lätt fel och sidan bakom kom fram.
              Krysset uppe i hörnet är vägen ut. */}
          <div className="absolute inset-0 bg-[#061a2e]/65 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]" />

          <div className="relative w-full sm:max-w-lg max-h-[90vh] overflow-y-auto animate-[popIn_0.28s_cubic-bezier(0.16,1,0.3,1)]">
            {showHeroPopup ? (
              <AdFunnel refCode={null} onClose={dismissHeroPopup} source="organic" skipHook visitId={popupVisitId} />
            ) : showBrevPopup ? (
              <AdFunnel refCode={brevRef} onClose={dismissBrevPopup} source="brev" visitId={popupVisitId} />
            ) : showFbPopup ? (
              <AdFunnel refCode={fbRef} onClose={dismissFbPopup} source="annons" visitId={popupVisitId} />
            ) : (
              <AdFunnel refCode={null} onClose={dismissOrganicPopup} source="organic" visitId={popupVisitId} />
            )}
          </div>

          <style jsx>{`
            @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
            @keyframes popIn {
              from { opacity: 0; transform: translateY(24px) scale(0.98); }
              to { opacity: 1; transform: translateY(0) scale(1); }
            }
          `}</style>
        </div>
      )}

    </>
  );
}
