'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import FlowCheckpoints from '@/components/FlowCheckpoints';
import { BRAND, Wordmark } from '@/components/Logo';
import { useMainSiteUrl } from '@/lib/useMainSiteUrl';
import { parsePlan } from '@/lib/signupUrl';
import { TIDIGARE_PRIS, TIDIGARE_PRIS_KOD, TIDIGARE_PRIS_STORAGE } from '@/lib/tidigare-pris';
import { baraArsbetalning } from '@/lib/arsbetalning';

// Samma färger som startsidan och popupen (BRAND, ombrandningen 2026-12-05):
// marinblått bär sidan, ljusblått märker bockar och länkar. Korallen är borta.
const NAV_BG = BRAND.navy;

function SignupForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { signUp, refreshProfile } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const mainSiteUrl = useMainSiteUrl();
  const redirectUrl = searchParams.get('redirect') || '/';

  // Nya kunder registrerar sig i Bli kund-popupen på startsidan sedan
  // 2026-12-19. Gamla länkar hit (mejl som redan gått ut) skickas dit, med
  // mejladressen i #-delen. Bara länken med tidigare pris (?p=) stannar här,
  // eftersom priset sparas via /betalning.
  useEffect(() => {
    if (searchParams.get('p')) return;
    const { hostname, port, protocol, hash } = window.location;
    const lokal = hostname === 'localhost' || hostname.endsWith('.localhost');
    const start = lokal ? `${protocol}//localhost${port ? `:${port}` : ''}/` : 'https://www.enklabokslut.se/';
    window.location.replace(`${start}?start=bli-kund&k=gammal-lank${hash}`);
  }, [searchParams]);

  // Namn och mejl som besökaren redan skrivit, i popupen eller i mejlet med
  // länken. De ligger i #-delen (se signupUrl.ts) och fylls bara i tomma fält.
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const prefillEmail = hash.get('email');
    const prefillNamn = hash.get('namn');
    if (prefillEmail) setEmail((v) => v || prefillEmail);
    if (prefillNamn) setFullName((v) => v || prefillNamn);
  }, []);

  // Upplägget kunden valde på webbplatsen kommer hit som ?plan=. Härifrån och
  // fram till /betalning är vi på samma origin, så det får ligga i sessionStorage
  // (sessionStorage på enklabokslut.se går inte att läsa på app-subdomänen).
  useEffect(() => {
    const plan = parsePlan(searchParams.get('plan'));
    if (plan) {
      try { sessionStorage.setItem('billingPeriod', plan); } catch {}
    }
  }, [searchParams]);

  // Länken med det tidigare priset (?p=). localStorage och inte sessionStorage,
  // så att den överlever att kunden bekräftar mejlen i en ny flik. Betalningen
  // sparar den sedan på profilen, och det är bara där priset avgörs.
  const [tidigarePris, setTidigarePris] = useState(false);
  useEffect(() => {
    try {
      if (searchParams.get('p') === TIDIGARE_PRIS_KOD) localStorage.setItem(TIDIGARE_PRIS_STORAGE, TIDIGARE_PRIS_KOD);
      setTidigarePris(localStorage.getItem(TIDIGARE_PRIS_STORAGE) === TIDIGARE_PRIS_KOD);
    } catch {
      setTidigarePris(searchParams.get('p') === TIDIGARE_PRIS_KOD);
    }
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!acceptedTerms) {
      setError('Du måste godkänna villkoren för att skapa ett konto');
      return;
    }

    setLoading(true);

    if (password.length < 6) {
      setError('Lösenordet måste vara minst 6 tecken');
      setLoading(false);
      return;
    }

    try {
      const { error } = await signUp(email, password, fullName);
      if (error) {
        setError(error.message || 'Ett fel uppstod vid registrering');
        setLoading(false);
      } else {
        await new Promise(resolve => setTimeout(resolve, 500));
        await refreshProfile();
        router.push(redirectUrl);
      }
    } catch {
      setError('Något gick fel. Försök igen.');
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {tidigarePris && (
        <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-xl text-sm">
          {baraArsbetalning() ? (
            <>Ditt pris: <strong>{TIDIGARE_PRIS.yearlyPrice.toLocaleString('sv-SE')} kr för hela året</strong> exkl. moms. För 2026 finns bara årsbetalning.</>
          ) : (
            <>
              Ditt pris: <strong>{TIDIGARE_PRIS.price} kr/mån</strong> eller{' '}
              <strong>{TIDIGARE_PRIS.yearlyPrice.toLocaleString('sv-SE')} kr/år</strong> exkl. moms.
            </>
          )}
          Du hade kontakt med oss innan vi höjde priset, så det tidigare priset gäller för dig.
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="fullName" className="block text-sm font-semibold text-slate-700 mb-1.5">
          Namn
        </label>
        <input
          id="fullName"
          type="text"
          required
          value={fullName}
          onChange={e => setFullName(e.target.value)}
          className="w-full px-4 py-3 text-base text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition placeholder-slate-400"
          style={{ '--tw-ring-color': BRAND.blue } as React.CSSProperties}
          placeholder="För- och efternamn"
        />
      </div>

      <div>
        <label htmlFor="email" className="block text-sm font-semibold text-slate-700 mb-1.5">
          E-postadress
        </label>
        <input
          id="email"
          type="email"
          required
          value={email}
          onChange={e => setEmail(e.target.value)}
          className="w-full px-4 py-3 text-base text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition placeholder-slate-400"
          style={{ '--tw-ring-color': BRAND.blue } as React.CSSProperties}
          placeholder="din@epost.se"
        />
      </div>

      <div>
        <label htmlFor="password" className="block text-sm font-semibold text-slate-700 mb-1.5">
          Lösenord
        </label>
        <input
          id="password"
          type="password"
          required
          value={password}
          onChange={e => setPassword(e.target.value)}
          className="w-full px-4 py-3 text-base text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition placeholder-slate-400"
          style={{ '--tw-ring-color': BRAND.blue } as React.CSSProperties}
          placeholder="Minst 6 tecken"
        />
      </div>

      {/* Godkänn villkoren */}
      <label className="flex items-start gap-3 cursor-pointer select-none mt-1">
        <input
          type="checkbox"
          checked={acceptedTerms}
          onChange={e => setAcceptedTerms(e.target.checked)}
          className="mt-0.5 w-4 h-4 flex-shrink-0 rounded border-slate-300 cursor-pointer"
          style={{ accentColor: NAV_BG }}
        />
        <span className="text-[13px] text-slate-600 leading-relaxed">
          Jag godkänner{' '}
          <a href={`${mainSiteUrl}/allmanna-villkor`} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2 hover:opacity-80" style={{ color: BRAND.blue }}>
            Allmänna villkor
          </a>
          ,{' '}
          <a href={`${mainSiteUrl}/pub`} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2 hover:opacity-80" style={{ color: BRAND.blue }}>
            Personuppgiftsbiträdesavtal
          </a>
          {' '}och{' '}
          <a href={`${mainSiteUrl}/integritetspolicy`} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2 hover:opacity-80" style={{ color: BRAND.blue }}>
            Integritetspolicy
          </a>
          .
        </span>
      </label>

      <button
        type="submit"
        disabled={loading || !acceptedTerms}
        className="w-full h-12 rounded-lg font-bold text-base text-white transition-opacity duration-200 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed mt-1"
        style={{ backgroundColor: NAV_BG }}
      >
        {loading ? 'Skapar konto…' : 'Skapa konto'}
      </button>

      <p className="text-center text-sm text-slate-500">
        Har du redan ett konto?{' '}
        <Link href="/auth/login" className="font-semibold underline-offset-2 hover:underline" style={{ color: BRAND.blue }}>
          Logga in
        </Link>
      </p>
    </form>
  );
}

export default function AppSignupPage() {
  const mainSiteUrl = useMainSiteUrl();
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">

      {/* Brand bar */}
      <div className="px-5 py-4" style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-md mx-auto">
          {/* Textloggan, som i startsidans meny. */}
          <a href={mainSiteUrl} className="inline-block transition-opacity hover:opacity-80">
            <Wordmark className="text-[22px]" />
          </a>
        </div>
      </div>

      <div className="flex-1 flex items-start sm:items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">

          <div className="mb-6 sm:mb-8">
            <FlowCheckpoints current={1} />
          </div>

          <div className="text-center mb-6 sm:mb-8">
            <h1 className="text-[28px] sm:text-3xl font-extrabold tracking-tight mb-2" style={{ color: NAV_BG }}>Skapa ditt konto</h1>
            <p className="text-slate-600 text-[15px]">Det tar under en minut att komma igång.</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8" style={{ boxShadow: `0 24px 64px ${NAV_BG}12` }}>
            <Suspense fallback={<div className="flex flex-col gap-4 animate-pulse"><div className="h-12 bg-slate-100 rounded-xl" /><div className="h-12 bg-slate-100 rounded-xl" /><div className="h-12 bg-slate-100 rounded-xl" /><div className="h-12 bg-slate-100 rounded-xl" /></div>}>
              <SignupForm />
            </Suspense>
          </div>

          {/* Trust line */}
          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 mt-8">
            {[
              baraArsbetalning() ? 'Betala efter bokslutet' : 'Ingen bindningstid',
              'Trygg & säker',
              'Fokus på enskilda firmor',
            ].map((item) => (
              <div key={item} className="flex items-center gap-1.5 text-[13px] text-slate-600">
                <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: BRAND.green }}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
                {item}
              </div>
            ))}
          </div>

        </div>
      </div>
    </div>
  );
}
