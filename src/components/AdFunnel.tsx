'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { Arspris } from '@/components/Arspris';
import { packages } from '@/data/packages';

// Annonsen säger 399 kr/mån. Fram till och med april betalas det årsvis, och det
// ska stå direkt under siffran — inte först när kunden kommer till betalningen.
const ENDAST_AR = baraArsbetalning();
const FOTRAD_BETALNING = ENDAST_AR
  ? 'Ingen betalning nu · 2026 betalas årsvis efter bokslutet'
  : 'Ingen betalning nu · Ingen bindningstid';
import { questions } from '@/data/kvalificera-questions';
import { trackLeadConversion } from '@/lib/google-ads';
import { signupUrl } from '@/lib/signupUrl';

// Samma palett som startsidan (BRAND i Logo.tsx): mörkblått bär första rutan
// precis som heron, ljusblå knapp på mörk botten, gröna bockar.
const ACCENT = BRAND.accent;
const SKY_SURFACE = BRAND.skySurface;
const MINT = BRAND.mintSurface;
const ERROR = '#b42318';
const NAV_BG = BRAND.navy;

// White body, navy headings, slate body copy — the same language /kvalificera
// and the brev-popup already use. Navy carries the action that moves you
// forward each screen; everything else reads like the rest of the site.
const TRACK = '#e2e8f0';
const NAV_TINT = SKY_SURFACE;

// Every stage fills this on desktop, so the card holds its size regardless of
// how much text a given stage has — no jumping between a tall "hook" and a
// short "how it works".
const DESKTOP_MIN_H = 'sm:min-h-[600px]';

// Varje annonsvariant har en egen "nästa bildruta". De flesta delar copy och
// byter bara bild; en variant kan skriva över rubrik, pris och fotnot när
// annonsen lovar något annat än 399 i månaden.
type Variant = {
  image: string;
  /**
   * Beskärningspunkt för bildremsan. Remsan är ~2,7 ggr bredare än hög, så av
   * en stående bild syns en smal våg på mitten och av en liggande bara dryga
   * halva höjden — vilket Y-värde som håller ansiktet helt inom remsan beror
   * alltså på bildens format och måste sättas per bild.
   */
  imagePosition: string;
  headline: string;
  headlineClass: string;
  price: string;
  priceUnit: string | null;
  /** Liten rad under priset — står intill siffran i alla popups. */
  priceNote: string | null;
  /** Annonspillen stängs av när rubriken redan säger vad besökaren klickade på. */
  hideSourcePill: boolean;
  /** Egen ruta som säger att reservationen inte binder besökaren vid något. */
  notBinding: boolean;
  /**
   * Korall-pill högst upp i hooken, på platsen där annonspillen annars sitter.
   * Säger varför det är läge att reservera nu. Texten är ett påstående om vår
   * kapacitet — den måste stämma med hur många firmor vi faktiskt tar emot.
   */
  scarcity: string | null;
  /**
   * Visa 399 kr/mån med årsrutan (Betalas årsvis + hela årets summa) i stället
   * för pris och priceNote. Gäller så länge bara årsbetalning finns.
   */
  arsruta: boolean;
  footnote: string;
};

const DEFAULT_VARIANT: Variant = {
  image: '/vinkafacebook.png',
  imagePosition: 'object-[62%_26%]',
  headline: 'Slipp bokföringen. Vi gör allt åt dig.',
  headlineClass: 'text-2xl sm:text-3xl',
  price: '399',
  priceUnit: 'kr/mån',
  priceNote: 'Allt ingår - inga överraskningar',
  hideSourcePill: false,
  notBinding: false,
  scarcity: null,
  arsruta: ENDAST_AR,
  footnote: `${questions.length} snabba frågor · Tar under en minut · Ingen betalning`,
};

// Reservationsannonsen: ett engångspris för hela bokslutet, och en plats som
// bokas — därför måste "inte bindande" synas redan här, inte först i formuläret.
const RESERVATION: Partial<Variant> = {
  headline: 'Reservera din plats inför bokslutet 2026',
  // Rubriken är dubbelt så lång som standardvariantens, så den får ett snäpp
  // mindre grad för att fortfarande rymmas på tre rader i mobil.
  headlineClass: 'text-[22px] sm:text-[28px]',
  price: '4788',
  priceUnit: 'kr',
  arsruta: false,
  hideSourcePill: true,
  notBinding: true,
  footnote: `${questions.length} snabba frågor · Tar under en minut · Inte bindande`,
};

const VARIANTS: Record<string, Partial<Variant>> = {
  'fb-pris': { image: '/vinkafacebook.png' },
  'fb-b': { image: '/popup1.png' },
  'fb-c': { image: '/popup2.png' },
  // Samma utbytta bild som fb-f — samma beskärning krävs.
  'fb-d': { image: '/popup3.png', imagePosition: 'object-[50%_5%]' },
  // Knapphetspillen sitter bara på fb-e — fb-f är i övrigt identisk, så
  // skillnaden i utfall går att läsa som pillens egen effekt.
  'fb-e': { ...RESERVATION, image: '/vinkafacebook.png', scarcity: 'Begränsat antal platser' },
  // Liggande bild, ansiktet högt upp — remsan måste börja nära överkanten för
  // att håret ska få plats.
  'fb-f': { ...RESERVATION, image: '/popup4.png', imagePosition: 'object-[50%_5%]' },
  // Standardpopupen rakt av — 399 i månaden och vinkbilden. Samma innehåll som
  // fb-pris, men en egen kod så annonsen den ligger på kan mätas för sig.
  'fb-g': { image: '/vinkafacebook.png' },
};

const howItWorks = [
  { t: 'Du mejlar in dina underlag', d: 'Kvitton och fakturor, precis som de ser ut.' },
  { t: 'Vi sköter resten', d: 'Bokföring, moms och bokslut — allt ingår.' },
  { t: 'Vi lämnar in till Skatteverket', d: 'Deklarationen är klar. Du gör inget mer.' },
];

function Check({ className = 'w-3 h-3' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

/** Top-left back / top-right close controls. Dark-on-photo for the hook stage, light-on-white everywhere else. */
function TopControl({ onClick, label, dark, children }: { onClick: () => void; label: string; dark: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={`pointer-events-auto w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-full transition-colors ${
        dark ? 'bg-black/25 text-white/80 hover:text-white hover:bg-black/40' : 'bg-slate-100 text-slate-400 hover:text-slate-600 hover:bg-slate-200'
      }`}
    >
      {children}
    </button>
  );
}

type Stage = 'hook' | 'how' | 'questions' | 'choose' | 'contact' | 'done' | 'fail';

// "Så funkar det"-steget är tillfälligt avstängt: hooken tappade sex gånger
// fler besökare än kontaktformuläret, och ett mellansteg till innan frågorna
// gjorde vägen längre utan att tillföra något de inte redan läst. Sätt till
// true för att ta tillbaka det — steget självt ligger kvar orört nedan.
const SHOW_HOW_STAGE = false;

// Hur långt in i kontaktformuläret besökaren hann. Ordningen är själva poängen:
// vi sparar bara den längsta punkt de nått, så ett avhopp går att läsa som
// "de fyllde i namn och mejl men vände vid telefonnumret".
const CONTACT_PROGRESS = ['opened', 'name', 'email', 'method', 'phone', 'notes'] as const;
type ContactProgress = (typeof CONTACT_PROGRESS)[number];

export default function AdFunnel({ refCode, onClose, source = 'annons', visitId = null, skipHook = false }: { refCode: string | null; onClose?: () => void; source?: 'annons' | 'brev' | 'organic'; visitId?: number | null; skipHook?: boolean }) {
  // skipHook: besökaren klickade sig hit från "Kom igång" och har redan läst
  // sidan bakom — att visa kroken igen hade bara blivit ett klick till.
  //
  // Efter frågorna finns två vägar ut, för alla: skapa konto direkt (så kom 6 av
  // 8 nya kunder i november–december) eller få ett mejl med hur det funkar och
  // en länk för att komma igång. Mötesvägen är borttagen (2026-12-19): ett
  // mejl som redan gått iväg är smidigare än ett samtal som ska passa båda.
  const afterQuestions: Stage = 'choose';
  const [stage, setStage] = useState<Stage>(skipHook ? 'questions' : 'hook');
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, boolean | 'unknown'>>({});
  const [failReason, setFailReason] = useState('');

  // Records how far this visitor got, on the same qr_visits row logged when
  // the popup was shown — lets us see where people drop off per code.
  const track = useCallback(
    (payload: Record<string, unknown>) => {
      if (!visitId) return;
      fetch('/api/qr-track', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: visitId, ...payload }),
        // Avhoppen är själva det vi mäter, så sista requesten måste överleva
        // att fliken stängs.
        keepalive: true,
      }).catch(() => {});
    },
    [visitId]
  );

  useEffect(() => {
    const payload: Record<string, unknown> = { stage };

    // För 'questions' är steget där de stannade; för 'fail' är det frågan som
    // diskvalificerade dem — det senare säger vilket kriterium som sållar bort
    // annonsens publik.
    if (stage === 'questions' || stage === 'fail') payload.step = step;

    // Mobil eller dator följer med varje steg, inte bara kontaktsteget — annars
    // går det inte att se var mobilbesökarna faller bort.
    payload.isMobile = window.matchMedia('(max-width: 640px)').matches;

    if (stage === 'contact') {
      payload.contactProgress = 'opened';
      // Testar hypotesen att tangentbordet skymmer skicka-knappen.
      payload.viewportH = Math.round(window.innerHeight);
    }

    track(payload);
  }, [stage, step, track]);

  // Bara framsteg sparas, aldrig ett kliv bakåt — annars skulle en besökare som
  // hoppar tillbaka till namnfältet se ut att ha kommit kortare än de gjorde.
  const progressRef = useRef<ContactProgress>('opened');
  const markProgress = (p: ContactProgress) => {
    if (CONTACT_PROGRESS.indexOf(p) <= CONTACT_PROGRESS.indexOf(progressRef.current)) return;
    progressRef.current = p;
    track({ contactProgress: p });
  };

  const failedSubmits = useRef(0);
  const markFailedSubmit = () => {
    failedSubmits.current += 1;
    track({ submitAttempts: failedSubmits.current });
  };

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const answer = (value: boolean) => {
    const q = questions[step];
    setAnswers({ ...answers, [q.id]: value });

    if (value === q.disqualifyOn) {
      setFailReason(q.reason);
      setStage('fail');
      return;
    }
    if (step + 1 >= questions.length) setStage(afterQuestions);
    else setStep(step + 1);
  };

  // "Vet inte" never disqualifies — Erik reads these answers by hand in the
  // lead notification, so an unsure visitor still gets through to the form.
  const answerUnknown = () => {
    const q = questions[step];
    setAnswers({ ...answers, [q.id]: 'unknown' });
    if (step + 1 >= questions.length) setStage(afterQuestions);
    else setStep(step + 1);
  };

  // Skapa konto lämnar popupen och går raka vägen till registreringen. Förut
  // gick den via /skaffa, som visade priset en gång till med knappen långt ner
  // på mobil — ett steg där folk som redan bestämt sig kunde tappas.
  // Har besökaren hunnit skriva namn och mejl följer de med.
  const startSignup = () => {
    track({ stage: 'signup' });
    window.location.href = signupUrl(ENDAST_AR ? 'yearly' : null, { email, namn: name });
  };

  const back = () => {
    if (stage === 'contact') setStage('choose');
    else if (stage === 'choose') setStage('questions');
    else if (stage === 'how') setStage('hook');
    // Utan kroken finns inget steg bakom första frågan att gå tillbaka till.
    else if (stage === 'questions' && step === 0) { if (!skipHook) setStage(SHOW_HOW_STAGE ? 'how' : 'hook'); }
    else if (stage === 'questions') setStep(step - 1);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSendError('');
    try {
      const res = await fetch('/api/valkommen-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          notes,
          ref: refCode,
          answers,
          contactMethod: 'email',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Något gick fel');
      trackLeadConversion();
      setStage('done');
    } catch (err: any) {
      setSendError(err.message || 'Något gick fel. Försök igen.');
      markFailedSubmit();
    } finally {
      setSending(false);
    }
  };

  const showBack = stage === 'how' || stage === 'choose' || stage === 'contact' || (stage === 'questions' && !(skipHook && step === 0));
  const onPhoto = stage === 'hook';
  const variant: Variant = { ...DEFAULT_VARIANT, ...((refCode && VARIANTS[refCode]) || {}) };

  return (
    <div
      className={`relative w-full rounded-2xl shadow-2xl overflow-hidden bg-white sm:flex sm:flex-col ${DESKTOP_MIN_H}`}
    >
      {/* Top controls float above whatever the stage renders */}
      <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between pointer-events-none">
        {showBack ? (
          <TopControl onClick={back} label="Tillbaka" dark={onPhoto}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </TopControl>
        ) : <span />}

        {onClose && (
          <TopControl onClick={onClose} label="Stäng" dark={onPhoto}>
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </TopControl>
        )}
      </div>

      {/* ── Kroken: annonsens nästa bildruta, sen mörkblått som startsidans
          hero. Fotot slutar i samma svängda kant som heron, här liggande. ── */}
      {stage === 'hook' && (
        <div className="sm:flex-1 sm:flex sm:flex-col sm:min-h-0" style={{ backgroundColor: NAV_BG }}>
          <div className="relative h-40 sm:h-48 flex-shrink-0">
            <Image src={variant.image} alt="" fill priority sizes="(min-width: 640px) 512px, 100vw" className={`object-cover ${variant.imagePosition}`} />
            <svg className="absolute -bottom-px inset-x-0 w-full h-9 sm:h-11" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 20V3C17 3 30 7 46 13.5C61 19 78 20 100 20Z" fill={NAV_BG} />
            </svg>
          </div>

          <div className="px-6 sm:px-9 pt-3 pb-7 sm:pb-9 sm:flex-1 sm:flex sm:flex-col sm:justify-center">
            {source !== 'organic' && !variant.hideSourcePill ? (
              <span className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full text-xs font-semibold mb-4 bg-white/10 text-white">
                {source === 'brev' ? (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-5m-1.5-9.5a2.121 2.121 0 013 3L12 12l-4 1 1-4 8.5-8.5z" />
                  </svg>
                )}
                {source === 'brev' ? 'Du kom hit via vårt brev' : 'Du kom hit via vår annons'}
              </span>
            ) : (
              <div className="w-12 h-[5px] rounded-full mb-5" style={{ backgroundColor: ACCENT }} />
            )}

            <h2 className={`${variant.headlineClass} font-bold tracking-[-0.01em] leading-tight mb-5 text-white`}>
              {variant.headline}
            </h2>

            {variant.arsruta ? (
              <div className="mb-6">
                <Arspris manad={packages[0].price} ar={packages[0].yearlyPrice} accent={BRAND.sky} kompakt />
              </div>
            ) : (
            <div className="mb-6">
              <div className="flex items-end justify-between gap-3">
                <div className="flex items-end gap-2">
                  <span className="text-5xl sm:text-6xl font-extrabold leading-none text-white">{variant.price}</span>
                  {variant.priceUnit && <span className="text-base sm:text-lg font-semibold mb-1 text-white/60">{variant.priceUnit}</span>}
                </div>
                {variant.scarcity && (
                  <span
                    className="inline-flex items-center gap-1.5 flex-shrink-0 px-3 py-1.5 mb-1 rounded-full text-[11px] sm:text-xs font-semibold leading-tight"
                    style={{ backgroundColor: `${ACCENT}26`, color: ACCENT, border: `1px solid ${ACCENT}55` }}
                  >
                    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    {variant.scarcity}
                  </span>
                )}
              </div>
              {variant.priceNote && <p className="text-sm mt-2 text-white/60">{variant.priceNote}</p>}
            </div>
            )}

            <ul className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:gap-y-3 mb-6">
              {['Bokföring', 'Moms', 'Bokslut', 'Deklaration'].map((item) => (
                <li key={item} className="flex items-center gap-2.5">
                  <span
                    className="flex-shrink-0 w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: `${ACCENT}2e`, color: ACCENT }}
                  >
                    <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  </span>
                  <span className="text-sm sm:text-base font-semibold text-white">{item}</span>
                </li>
              ))}
            </ul>

            {variant.notBinding && (
              <div className="flex items-start gap-3 rounded-xl px-4 py-3 mb-6 bg-white/[0.06] border border-white/10">
                <span
                  className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: `${ACCENT}2e`, color: ACCENT }}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </span>
                <p className="text-sm sm:text-[15px] leading-snug text-white">
                  <span className="font-bold">Att reservera är inte bindande.</span>{' '}
                  <span className="text-white/65">Du bestämmer dig när vi börjar med dina underlag och betalar när vi lämnat in till Skatteverket — inget nu, inget i förskott.</span>
                </p>
              </div>
            )}

            <div className="sticky bottom-0 z-10 pt-3 pb-1 border-t border-white/10 sm:static sm:pt-0 sm:pb-0 sm:border-t-0 sm:mt-auto" style={{ backgroundColor: NAV_BG }}>
              <button
                onClick={() => setStage(SHOW_HOW_STAGE ? 'how' : 'questions')}
                className="w-full h-[52px] sm:h-14 rounded-lg font-bold text-[16px] transition-colors duration-200 hover:bg-[#8db6f5]"
                style={{ backgroundColor: ACCENT, color: NAV_BG }}
              >
                Ja, kolla om det passar
              </button>
              <p className="text-center text-xs sm:text-sm mt-3 text-white/50">
                {variant.footnote}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── Genomgången: kort, tre led, mail-in-historien ── */}
      {stage === 'how' && (
        <div className="px-6 sm:px-9 pt-14 sm:pt-16 pb-7 sm:pb-9 sm:flex-1 sm:flex sm:flex-col sm:justify-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight mb-6 sm:mb-8" style={{ color: NAV_BG }}>Du mejlar in. Vi gör resten.</h2>

          <div className="space-y-4 sm:space-y-5 mb-7 sm:mb-9">
            {howItWorks.map((s, i) => (
              <div key={s.t} className="flex items-start gap-3.5">
                <span
                  className="flex-shrink-0 w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-bold text-white"
                  style={{ backgroundColor: NAV_BG }}
                >
                  {i + 1}
                </span>
                <div>
                  <p className="text-[15px] sm:text-base font-bold leading-snug" style={{ color: NAV_BG }}>{s.t}</p>
                  <p className="text-sm sm:text-base leading-relaxed mt-0.5 text-slate-500">{s.d}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="sticky bottom-0 z-10 pt-3 pb-1 bg-white border-t border-slate-100 sm:static sm:pt-0 sm:pb-0 sm:bg-transparent sm:border-t-0 sm:mt-auto">
            <button
              onClick={() => setStage('questions')}
              className="w-full py-4 sm:py-5 rounded-lg font-bold text-white text-[15px] sm:text-base transition-all duration-200 hover:bg-[#123250]"
              style={{ backgroundColor: NAV_BG }}
            >
              Se om det passar min firma
            </button>
            <p className="text-center text-xs sm:text-sm mt-3 text-slate-400">
              {questions.length} korta ja/nej-frågor
            </p>
          </div>
        </div>
      )}

      {/* ── Kvalificeringen — i popupen, inte på en egen sida ── */}
      {stage === 'questions' && (() => {
        const q = questions[step];
        return (
          <div className="px-6 sm:px-9 pt-14 sm:pt-16 pb-7 sm:pb-9 sm:flex-1 sm:flex sm:flex-col">
            <div className="flex items-center gap-1.5 mb-5 sm:mb-7">
              {questions.map((_, i) => (
                <div
                  key={i}
                  className="flex-1 h-1 sm:h-1.5 rounded-full transition-colors duration-300"
                  style={{ backgroundColor: i <= step ? NAV_BG : TRACK }}
                />
              ))}
            </div>

            <p className="text-sm font-semibold mb-3 text-slate-500">
              Fråga {step + 1} av {questions.length}
            </p>

            <div className="sm:min-h-[120px]">
              <h2 className="text-xl sm:text-3xl font-extrabold leading-snug mb-2.5 sm:mb-4" style={{ color: NAV_BG }}>{q.text}</h2>
              {/* Förklaringen står synlig på alla skärmar; tidigare låg den
                  bakom ett frågetecken på dator, och hover finns inte på touch. */}
              <p className="text-[15px] sm:text-base leading-relaxed text-slate-600">{q.help}</p>
              {q.items && (
                <ul className="mt-2.5 space-y-1.5">
                  {q.items.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-[15px] sm:text-base leading-snug" style={{ color: NAV_BG }}>
                      <span className="mt-[7px] w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: NAV_BG }} aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="sticky bottom-0 z-10 mt-6 pt-3 pb-1 bg-white border-t border-slate-100 sm:static sm:mt-auto sm:pt-8 sm:pb-0 sm:bg-transparent sm:border-t-0">
              <div className="flex gap-3">
                {[true, false].map((value) => (
                  <button
                    key={String(value)}
                    onClick={() => answer(value)}
                    className="flex-1 py-4 sm:py-5 rounded-lg border-2 font-bold text-base sm:text-lg transition-colors duration-150 border-slate-300 bg-white hover:border-[#0a233d] hover:bg-[#ecf3fc]"
                    style={{ color: NAV_BG }}
                  >
                    {value ? 'Ja' : 'Nej'}
                  </button>
                ))}
              </div>

              <button
                onClick={answerUnknown}
                className="w-full mt-3 py-3 rounded-lg text-sm font-semibold text-slate-500 bg-slate-50 border border-slate-200 hover:bg-slate-100 transition-colors"
              >
                Vet inte — fortsätt ändå
              </button>

              <button
                onClick={back}
                className="block w-full mt-4 text-sm text-slate-400 hover:text-slate-600 transition-colors text-center"
              >
                {step === 0 ? 'Tillbaka' : 'Föregående fråga'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* ── Valet: skapa konto direkt, eller få allt på mejlen först ── */}
      {stage === 'choose' && (
        <div className="px-6 sm:px-9 pt-14 sm:pt-16 pb-7 sm:pb-9 sm:flex-1 sm:flex sm:flex-col sm:justify-center">
          <div className="flex items-center gap-3 mb-3 sm:mb-4">
            <span
              className="flex-shrink-0 w-9 h-9 sm:w-12 sm:h-12 rounded-full flex items-center justify-center"
              style={{ backgroundColor: MINT }}
            >
              <Check className="w-4 h-4 sm:w-6 sm:h-6 text-[#1d7a55]" />
            </span>
            <h2 className="text-xl sm:text-3xl font-extrabold leading-tight" style={{ color: NAV_BG }}>Du passar!</h2>
          </div>

          <p className="text-sm sm:text-base leading-relaxed mb-5 sm:mb-7 text-slate-600">
            Skapa ditt konto direkt, eller få allt på mejlen först och bestäm dig i lugn och ro.
          </p>

          {/* Skapa konto är huvudvägen — så kommer de flesta nya kunder — och
              får den fyllda knappen. Mejlet är reservvägen för den som vill läsa
              på först. */}
          <button
            type="button"
            onClick={startSignup}
            className="w-full py-4 sm:py-5 rounded-lg font-bold text-white text-base sm:text-lg transition-colors duration-200 hover:bg-[#123250]"
            style={{ backgroundColor: NAV_BG }}
          >
            Skapa konto
          </button>
          <p className="text-center text-xs sm:text-sm mt-2 text-slate-500">Tar under en minut</p>

          <div className="flex items-center gap-3 my-5 sm:my-6" aria-hidden="true">
            <span className="flex-1 h-px bg-slate-200" />
            <span className="text-xs font-semibold text-slate-400">eller</span>
            <span className="flex-1 h-px bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={() => setStage('contact')}
            className="w-full flex items-center gap-4 text-left rounded-2xl px-4 sm:px-5 py-3.5 sm:py-4 bg-white border-2 border-slate-200 transition-colors hover:border-[#9cc9ec] hover:bg-[#f7faff]"
          >
            <span
              className="flex-shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center"
              style={{ backgroundColor: NAV_TINT, color: NAV_BG }}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] sm:text-base font-bold leading-snug" style={{ color: NAV_BG }}>Få info via mejl</span>
              <span className="block text-xs sm:text-sm text-slate-500 leading-snug mt-0.5">Hur det funkar och vad det kostar, direkt i inkorgen</span>
            </span>
            <svg className="w-5 h-5 flex-shrink-0 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>

          <p className="text-center text-xs sm:text-sm mt-5 sm:mt-6 text-slate-500">
            {FOTRAD_BETALNING}
          </p>
        </div>
      )}

      {/* ── Kontaktuppgifter ── */}
      {stage === 'contact' && (
        <div className="px-6 sm:px-9 pt-10 sm:pt-16 pb-5 sm:pb-9 sm:flex-1 sm:flex sm:flex-col sm:justify-center">
          <div className="flex items-center gap-3 mb-3 sm:mb-5">
            <span
              className="flex-shrink-0 w-9 h-9 sm:w-12 sm:h-12 rounded-full flex items-center justify-center"
              style={{ backgroundColor: MINT }}
            >
              <Check className="w-4 h-4 sm:w-6 sm:h-6 text-[#1d7a55]" />
            </span>
            <h2 className="text-xl sm:text-3xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
              Vart ska vi mejla?
            </h2>
          </div>

          <p className="text-sm sm:text-base leading-relaxed mb-3 sm:mb-7 text-slate-500">
            Mejlet kommer direkt, med hur allt fungerar, vad det kostar och en länk för att komma igång. Inget säljsamtal.
          </p>

          <form onSubmit={submit} className="space-y-2.5 sm:space-y-4">
            {([
              { id: 'popup-namn', label: 'Namn', value: name, set: setName, type: 'text', autoComplete: 'name', progress: 'name' as const },
              { id: 'popup-epost', label: 'E-post', value: email, set: setEmail, type: 'email', autoComplete: 'email', progress: 'email' as const },
            ]).map((f) => (
              <div key={f.label}>
                <label htmlFor={f.id} className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold mb-1 sm:mb-1.5 text-slate-600">
                  {f.label}
                </label>
                <input
                  id={f.id}
                  type={f.type}
                  value={f.value}
                  required
                  autoComplete={f.autoComplete}
                  onChange={(e) => f.set(e.target.value)}
                  // Ett tomt fält som lämnas är inget framsteg — bara ifyllt räknas.
                  onBlur={() => { if (f.value.trim()) markProgress(f.progress); }}
                  className="w-full px-4 py-2.5 sm:py-3.5 rounded-lg text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-300"
                  style={{ color: NAV_BG }}
                />
              </div>
            ))}

            <div>
              <label htmlFor="popup-telefon" className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold mb-1 sm:mb-1.5 text-slate-600">
                Mobilnummer
                <span className="font-normal text-slate-500">· Frivilligt, då får du länken på sms också</span>
              </label>
              <input
                id="popup-telefon"
                type="tel"
                value={phone}
                autoComplete="tel"
                onChange={(e) => setPhone(e.target.value)}
                onBlur={() => { if (phone.trim()) markProgress('phone'); }}
                className="w-full px-4 py-2.5 sm:py-3.5 rounded-lg text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-300"
                style={{ color: NAV_BG }}
              />
            </div>

            <div>
              <label htmlFor="popup-anteckningar" className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold mb-1 sm:mb-1.5 text-slate-600">
                Har du en fråga?
                <span className="font-normal text-slate-500">· Frivilligt, svaret står i mejlet</span>
              </label>
              <textarea
                id="popup-anteckningar"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => { if (notes.trim()) markProgress('notes'); }}
                rows={2}
                placeholder="T.ex. Jag har en webbshop, funkar det?"
                className="w-full px-4 py-2.5 sm:py-3.5 rounded-lg text-base outline-none transition-colors bg-white border border-slate-300 focus:border-[#2a72b5] focus:ring-2 focus:ring-[#2a72b5]/20 placeholder:text-slate-300 resize-none"
                style={{ color: NAV_BG }}
              />
            </div>

            <div className="sticky bottom-0 z-10 pt-2 pb-1 space-y-2 bg-white border-t border-slate-100 sm:static sm:pt-0 sm:pb-0 sm:space-y-0 sm:bg-transparent sm:border-t-0">
              {sendError && <p className="text-sm text-center sm:mb-2" style={{ color: ERROR }}>{sendError}</p>}
              <button
                type="submit"
                disabled={sending}
                className="w-full py-3.5 sm:py-5 rounded-lg font-bold text-white text-[15px] sm:text-base transition-colors duration-200 hover:bg-[#123250] disabled:opacity-50"
                style={{ backgroundColor: NAV_BG }}
              >
                {sending ? 'Skickar…' : 'Skicka mejlet till mig'}
              </button>
            </div>
          </form>

          <p className="text-center text-xs sm:text-sm mt-1.5 sm:mt-2 text-slate-500">
            {FOTRAD_BETALNING}
          </p>
        </div>
      )}

      {/* ── Klart ── */}
      {stage === 'done' && (
        <div className="px-6 sm:px-9 pt-14 sm:pt-16 pb-9 text-center sm:flex-1 sm:flex sm:flex-col sm:justify-center">
          <span
            className="inline-flex w-14 h-14 sm:w-16 sm:h-16 rounded-full items-center justify-center mb-5 mx-auto"
            style={{ backgroundColor: MINT }}
          >
            <Check className="w-7 h-7 sm:w-8 sm:h-8 text-[#1d7a55]" />
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold mb-2.5" style={{ color: NAV_BG }}>Tack{name ? `, ${name.split(' ')[0]}` : ''}!</h2>
          <p className="text-sm sm:text-base leading-relaxed mb-5 text-slate-600">
            Mejlet är på väg till dig.
          </p>

          {/* Skärmen säger bara det som redan har hänt — inget "vi hör av oss".
              Mejlet och sms:et skickas av servern direkt efter svaret hit. */}
          <div className="flex items-start gap-3 text-left rounded-xl px-4 py-3.5 mb-6 bg-slate-50 border border-slate-200">
            <span
              className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
              style={{ backgroundColor: NAV_TINT, color: NAV_BG }}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </span>
            <p className="text-sm sm:text-base leading-relaxed" style={{ color: NAV_BG }}>
              Vi har skickat ett mejl till <span className="font-semibold break-all">{email}</span> med hur allt fungerar, vad det kostar och en länk för att skapa ditt konto.
              {phone.trim() && <> Länken kommer också på sms.</>}
              <span className="block text-xs sm:text-sm mt-1.5 text-slate-500">Ser du det inte inom några minuter, kolla skräpposten.</span>
            </p>
          </div>

          <button
            type="button"
            onClick={startSignup}
            className="w-full py-3.5 sm:py-4 mb-3 rounded-lg font-bold text-white text-[15px] sm:text-base transition-colors duration-200 hover:bg-[#123250]"
            style={{ backgroundColor: NAV_BG }}
          >
            Skapa konto direkt
          </button>
          {onClose ? (
            <button
              onClick={onClose}
              className="w-full py-3.5 sm:py-4 rounded-lg font-bold text-[15px] sm:text-base transition-colors border border-slate-300 hover:bg-slate-50"
              style={{ color: NAV_BG }}
            >
              Stäng och titta runt
            </button>
          ) : (
            <Link href="/" className="text-sm sm:text-base font-semibold text-slate-400 transition-colors hover:text-slate-600">
              Till startsidan
            </Link>
          )}
        </div>
      )}

      {/* ── Diskvalificerad ── */}
      {stage === 'fail' && (
        <div className="px-6 sm:px-9 pt-14 sm:pt-16 pb-9 text-center sm:flex-1 sm:flex sm:flex-col sm:justify-center">
          <span
            className="inline-flex w-14 h-14 sm:w-16 sm:h-16 rounded-full items-center justify-center mb-5 mx-auto"
            style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}
          >
            <svg className="w-7 h-7 sm:w-8 sm:h-8" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold mb-2.5" style={{ color: NAV_BG }}>Tyvärr</h2>
          <p className="text-sm sm:text-base leading-relaxed mb-7 text-slate-500">{failReason}</p>

          <Link
            href="/kontakt"
            onClick={onClose}
            className="block w-full py-3.5 sm:py-4 rounded-lg font-bold text-white text-[15px] sm:text-base transition-colors hover:bg-[#123250]"
            style={{ backgroundColor: NAV_BG }}
          >
            Kontakta oss ändå
          </Link>
          <button
            onClick={() => { setStep(0); setAnswers({}); setFailReason(''); setStage('questions'); }}
            className="mt-3.5 text-sm sm:text-base text-slate-400 transition-colors hover:text-slate-600"
          >
            Svara igen
          </button>
        </div>
      )}
    </div>
  );
}
