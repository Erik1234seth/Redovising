'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { questions } from '@/data/kvalificera-questions';
import { packages } from '@/data/packages';
import { parsePlan, signupUrl } from '@/lib/signupUrl';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { BRAND } from '@/components/Logo';

// Samma uttryck som Om oss och Priser: mörkblå hero med accentstreck och
// ljusblå knapp, sedan ljusblå yta med vita kort. Inga etiketter ovanför
// rubrikerna. På vit botten är knappen mörkblå, på mörk botten ljusblå.
const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const GREEN = BRAND.green;
const SKY_SURFACE = BRAND.skySurface;
const MINT_SURFACE = BRAND.mintSurface;
const TRACK = '#e2e8f0';

const KORT = 'w-full bg-white rounded-2xl shadow-[0_8px_30px_rgba(10,35,61,0.08)]';
const KNAPP_NAVY =
  'flex w-full items-center justify-center h-[52px] sm:h-14 rounded-lg font-bold text-[16px] text-white transition-colors duration-200 hover:bg-[#123250]';

// Varför vi ställer varje fråga. Själva frågorna och vad som diskvalificerar
// ligger i src/data/kvalificera-questions.ts.
const forklaringar: Record<string, string> = {
  enskild:
    'Vi fokuserar enbart på enskilda firmor. Det gör att vi kan använda de förenklade reglerna och erbjuda en enklare och mer prisvärd tjänst.',
  omsattning:
    'De förenklade reglerna gäller endast för enskilda firmor med en årsomsättning på högst 3 miljoner kronor. Har du en högre omsättning behöver du följa ett annat regelverk, och då passar Enkla Bokslut tyvärr inte.',
  anstallda:
    'Anställd personal innebär bland annat lönehantering, arbetsgivardeklarationer och fler regler att ta hänsyn till. Genom att rikta oss till företag utan anställda kan vi hålla tjänsten enkel, effektiv och prisvärd.',
  skog:
    'Skogs- och lantbruksverksamheter omfattas ofta av särskilda skatte- och bokföringsregler. För att kunna erbjuda en enkel och trygg tjänst riktar vi oss därför inte till dessa verksamheter.',
  taxi:
    'Persontransportverksamheter har ofta särskilda regler och en mer omfattande redovisning. För att hålla tjänsten enkel och prisvärd omfattas de inte av Enkla Bokslut.',
  utlandsmoms:
    'Enkla Bokslut är utvecklat för företag som endast redovisar svensk moms. Redovisning i andra länder innebär särskilda momsregler som inte ingår i tjänsten.',
  undantag:
    'Anställda, skogs- och lantbruk, taxi och moms i andra länder har egna regler: löner och arbetsgivardeklarationer, skogskonto, kassaregler och utländsk momsredovisning. Genom att låta bli dem kan vi hålla tjänsten enkel, trygg och prisvärd.',
};

const passar = [
  'Du driver enskild firma',
  'Du omsätter högst 3 miljoner kronor om året',
  'Du har inga anställda',
  'Du driver inte skogs- eller lantbruk',
  'Du driver inte taxi eller annan persontransport',
  'Du redovisar bara moms i Sverige',
];

function Bock({ className = 'w-5 h-5', color = GREEN }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`flex-shrink-0 ${className}`} fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/**
 * Ljusblå yta under menyn där korten i flödet ligger. Den fyller skärmen
 * (minus menyn), annars börjar sidfoten mitt på skärmen när kortet är kort.
 */
function Yta({ children }: { children: React.ReactNode }) {
  return (
    <section
      className="px-4 py-8 sm:py-16 min-h-[calc(100svh-66px)] flex flex-col sm:justify-center"
      style={{ backgroundColor: SKY_SURFACE }}
    >
      <div className="mx-auto w-full max-w-xl">{children}</div>
    </section>
  );
}

/**
 * Första skärmen. Visas också som Suspense-fallback, så att den förrenderade
 * sidan redan har rubriken och texten (och inte blinkar när flödet tar över).
 */
function Intro({ onStart }: { onStart?: () => void }) {
  return (
    <>
      <section style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-12 sm:pt-14 sm:pb-16 lg:pt-[72px] lg:pb-20">
          <div className="w-14 lg:w-16 h-[5px] lg:h-1.5 rounded-full mb-6 lg:mb-7" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[32px] sm:text-[44px] lg:text-[50px] font-bold leading-[1.1] tracking-[-0.02em] text-white max-w-[40rem]">
            Enkla Bokslut passar inte alla – och det är medvetet.
          </h1>
          <p className="mt-4 lg:mt-5 text-[17px] lg:text-[19px] leading-relaxed text-white/85 max-w-[34rem]">
            Vi har byggt tjänsten för enskilda firmor med enklare bokföring. Med en tydlig målgrupp kan vi erbjuda en tjänst som är enklare, snabbare och mer prisvärd. Svara på några korta frågor så ser vi om Enkla Bokslut passar din verksamhet.
          </p>
          <div className="flex flex-row gap-3 mt-8 lg:mt-9">
            <button
              type="button"
              onClick={onStart}
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-10 rounded-lg text-[16px] font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
              style={{ backgroundColor: ACCENT, color: NAV_BG }}
            >
              Starta
            </button>
            <Link
              href="/boka-mote"
              className="flex-1 sm:flex-none flex items-center justify-center h-12 lg:h-[52px] sm:px-7 rounded-lg border-2 border-white/80 text-white text-[16px] font-semibold transition-colors duration-200 hover:bg-white/10"
            >
              Boka gratis möte
            </Link>
          </div>
          <p className="mt-4 text-sm text-white/60">{questions.length} korta ja/nej-frågor</p>
        </div>
      </section>

      <section className="py-14 sm:py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight" style={{ color: NAV_BG }}>
            Enkla Bokslut passar dig om
          </h2>
          <ul className="mt-7 grid sm:grid-cols-2 gap-x-10 gap-y-3.5 max-w-3xl">
            {passar.map((p) => (
              <li key={p} className="flex gap-3">
                <Bock className="w-5 h-5 mt-0.5" />
                <span className="text-[16px] leading-relaxed" style={{ color: NAV_BG }}>{p}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onStart}
            className="mt-9 inline-flex items-center justify-center w-full sm:w-auto h-12 px-10 rounded-lg font-bold text-white transition-colors duration-200 hover:bg-[#123250]"
            style={{ backgroundColor: NAV_BG }}
          >
            Starta
          </button>
        </div>
      </section>
    </>
  );
}

function KvalificeraFlow() {
  const router = useRouter();
  // Kunden som kommer från priskortet på startsidan har redan valt upplägg, och
  // ska då inte få frågan igen på /skaffa utan gå direkt till kontoskapandet.
  // Fram till och med april blir varje val årsvis, även en gammal ?plan=monthly-länk.
  const endastAr = baraArsbetalning();
  const valdPlan = parsePlan(useSearchParams().get('plan'));
  const plan = endastAr && valdPlan ? 'yearly' : valdPlan;
  const pkg = packages[0];
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<'pass' | 'fail' | null>(null);
  const [failReason, setFailReason] = useState('');

  const answer = (value: boolean) => {
    const q = questions[step];
    if (value === q.disqualifyOn) {
      setFailReason(q.reason);
      setResult('fail');
      return;
    }
    if (step + 1 >= questions.length) {
      setResult('pass');
    } else {
      setStep(step + 1);
    }
  };

  const restart = () => {
    setStep(0);
    setResult(null);
    setFailReason('');
  };

  if (!started) {
    return <Intro onStart={() => setStarted(true)} />;
  }

  if (result === 'pass') {
    const steg = plan
      ? [
          { t: 'Skapa ditt konto', d: 'Tar under en minut.' },
          { t: 'Fyll i dina uppgifter', d: 'Några korta frågor om din verksamhet.' },
          { t: 'Mejla in dina underlag', d: 'Vi sköter resten och lämnar in till Skatteverket.' },
        ]
      : [
          endastAr
            ? { t: 'Betala efter bokslutet', d: 'För 2026 finns bara årsbetalning: 399 kr/mån, 4 788 kr för hela året när bokslutet är klart.' }
            : { t: 'Välj hur du vill betala', d: 'Månadsvis eller årsvis — du bestämmer.' },
          { t: 'Skapa ditt konto', d: 'Tar under en minut.' },
          { t: 'Mejla in dina underlag', d: 'Vi sköter resten och lämnar in till Skatteverket.' },
        ];

    return (
      <Yta>
        <div className={`${KORT} p-6 sm:p-10 text-center animate-[cardIn_0.5s_cubic-bezier(0.16,1,0.3,1)]`}>
          {/* Bock med pulserande ring */}
          <div className="relative w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-5 sm:mb-6">
            <span className="absolute inset-0 rounded-full animate-[ringPulse_2s_ease-out_infinite]" style={{ backgroundColor: `${GREEN}26` }} />
            <div className="relative w-full h-full rounded-full flex items-center justify-center" style={{ backgroundColor: MINT_SURFACE }}>
              <svg className="w-8 h-8 sm:w-10 sm:h-10" fill="none" stroke={GREEN} viewBox="0 0 24 24" aria-hidden="true">
                <path className="animate-[checkDraw_0.6s_ease-out_0.2s_both]" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" strokeDasharray="24" />
              </svg>
            </div>
          </div>

          <h1 className="text-[30px] sm:text-4xl font-extrabold leading-tight mb-3" style={{ color: NAV_BG }}>Perfekt – du passar!</h1>
          <p className="text-slate-600 text-[16px] leading-relaxed mb-7 sm:mb-8 max-w-sm mx-auto">
            Din verksamhet uppfyller allt vi behöver. Enkla Bokslut sköter din bokföring, ditt bokslut och din deklaration – allt ingår.
          </p>

          <div className="text-left rounded-xl p-5 sm:p-6 mb-6" style={{ backgroundColor: SKY_SURFACE }}>
            <h2 className="text-[17px] font-bold mb-4" style={{ color: NAV_BG }}>Så här går det till</h2>
            <ol className="space-y-4">
              {steg.map((s, i) => (
                <li key={s.t} className="flex items-start gap-3">
                  <span className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[13px] font-bold text-white" style={{ backgroundColor: NAV_BG }}>{i + 1}</span>
                  <div className="pt-0.5">
                    <p className="text-[15px] font-bold leading-snug" style={{ color: NAV_BG }}>{s.t}</p>
                    <p className="mt-0.5 text-sm text-slate-600 leading-snug">{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Bekräfta upplägget kunden valde på startsidan i stället för att fråga igen */}
          {plan && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3.5 mb-5 text-left">
              <div>
                <p className="text-xs text-slate-500">Ditt val</p>
                <p className="mt-0.5 text-sm font-bold leading-snug" style={{ color: NAV_BG }}>
                  {endastAr
                    ? `Årsbetalning 2026 · ${pkg.price} kr/mån, ${pkg.yearlyPrice.toLocaleString('sv')} kr för hela året`
                    : plan === 'yearly'
                    ? `Årsvis · ${pkg.yearlyPrice.toLocaleString('sv')} kr/år`
                    : `Månadsvis · ${pkg.price.toLocaleString('sv')} kr/mån`}
                  <span className="font-normal text-slate-500"> (exkl. moms)</span>
                </p>
              </div>
              {!endastAr && (
                <Link
                  href={`/skaffa?plan=${plan}`}
                  className="flex-shrink-0 text-sm font-semibold underline underline-offset-4"
                  style={{ color: BRAND.blue }}
                >
                  Byt upplägg
                </Link>
              )}
            </div>
          )}

          <button
            onClick={() => {
              if (plan) window.location.href = signupUrl(plan);
              else router.push('/skaffa');
            }}
            className={KNAPP_NAVY}
            style={{ backgroundColor: NAV_BG }}
          >
            {plan ? 'Skapa ditt konto' : endastAr ? 'Kom igång' : 'Välj upplägg och kom igång'}
          </button>
          <p className="text-sm text-slate-500 mt-3">
            {endastAr ? 'Ingen betalning nu · Faktura efter färdigt bokslut' : 'Ingen betalning nu · Ingen bindningstid'}
          </p>
          <Link href="/" className="inline-block mt-5 text-sm text-slate-400 hover:text-slate-600 transition-colors">
            Tillbaka till startsidan
          </Link>
        </div>

        <style jsx>{`
          @keyframes cardIn {
            from { opacity: 0; transform: translateY(16px) scale(0.98); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          @keyframes ringPulse {
            0% { transform: scale(1); opacity: 0.6; }
            70% { transform: scale(1.35); opacity: 0; }
            100% { transform: scale(1.35); opacity: 0; }
          }
          @keyframes checkDraw {
            from { stroke-dashoffset: 24; }
            to { stroke-dashoffset: 0; }
          }
        `}</style>
      </Yta>
    );
  }

  if (result === 'fail') {
    return (
      <Yta>
        <div className={`${KORT} p-6 sm:p-10 text-center`}>
          <span
            className="inline-flex w-14 h-14 sm:w-16 sm:h-16 rounded-full items-center justify-center mb-5"
            style={{ backgroundColor: SKY_SURFACE, color: NAV_BG }}
          >
            <svg className="w-7 h-7 sm:w-8 sm:h-8" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </span>
          <h1 className="text-[28px] sm:text-3xl font-extrabold mb-3" style={{ color: NAV_BG }}>Tyvärr</h1>
          <p className="text-slate-600 text-[16px] leading-relaxed mb-8 max-w-sm mx-auto">{failReason}</p>
          <Link href="/kontakt" className={KNAPP_NAVY} style={{ backgroundColor: NAV_BG }}>
            Kontakta oss
          </Link>
          <button onClick={restart} className="mt-4 text-sm font-semibold text-slate-500 hover:text-slate-700 transition-colors">
            Svara igen
          </button>
        </div>
      </Yta>
    );
  }

  const q = questions[step];

  return (
    <Yta>
      {/* På dator har kortet fast minsta höjd så att Ja/Nej hamnar på samma ställe för varje fråga. */}
      <div className={`${KORT} p-6 sm:p-10 sm:min-h-[560px] sm:flex sm:flex-col`}>
        <div className="flex items-center gap-1.5 mb-5 sm:mb-7" aria-hidden="true">
          {questions.map((_, i) => (
            <div
              key={i}
              className="flex-1 h-1.5 rounded-full transition-colors duration-300"
              style={{ backgroundColor: i <= step ? NAV_BG : TRACK }}
            />
          ))}
        </div>

        <p className="text-sm font-semibold text-slate-500 mb-2.5">
          Fråga {step + 1} av {questions.length}
        </p>
        <h1 className="text-[24px] sm:text-[30px] font-extrabold leading-snug" style={{ color: NAV_BG }}>{q.text}</h1>
        {forklaringar[q.id] && (
          <p className="mt-3 sm:mt-4 text-[15px] sm:text-base leading-relaxed text-slate-600">{forklaringar[q.id]}</p>
        )}

        {/* Förklaringen står synlig: hover finns inte på mobil. */}
        <div className="mt-5 flex items-start gap-3 rounded-xl px-4 py-3.5" style={{ backgroundColor: SKY_SURFACE }}>
          <svg className="flex-shrink-0 w-5 h-5 mt-px" fill="none" viewBox="0 0 24 24" stroke={BRAND.blue} strokeWidth={2} aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path strokeLinecap="round" d="M12 11v5M12 7.5v.5" />
          </svg>
          <div className="text-sm leading-relaxed" style={{ color: NAV_BG }}>
            <p>{q.help}</p>
            {q.items && (
              <ul className="mt-1.5 space-y-1 list-disc pl-5">
                {q.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            )}
          </div>
        </div>

        <div className="mt-7 sm:mt-auto sm:pt-8">
          <div className="flex gap-3">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                onClick={() => answer(value)}
                className="flex-1 py-4 sm:py-5 rounded-lg border-2 font-bold text-[17px] sm:text-lg transition-colors duration-150 border-slate-300 bg-white hover:border-[#0a233d] hover:bg-[#ecf3fc]"
                style={{ color: NAV_BG }}
              >
                {value ? 'Ja' : 'Nej'}
              </button>
            ))}
          </div>

          {step > 0 && (
            <button onClick={() => setStep(step - 1)} className="block w-full mt-5 text-sm text-slate-400 hover:text-slate-600 transition-colors text-center">
              Föregående fråga
            </button>
          )}
        </div>
      </div>
    </Yta>
  );
}

export default function KvalificeraPage() {
  return (
    <Suspense fallback={<Intro />}>
      <KvalificeraFlow />
    </Suspense>
  );
}
