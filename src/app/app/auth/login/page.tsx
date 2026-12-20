'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { BRAND, Wordmark } from '@/components/Logo';
import { useMainSiteUrl } from '@/lib/useMainSiteUrl';

// Samma färger som startsidan (BRAND, ombrandningen 2026-12-05). Korallen är borta.
const NAV_BG = BRAND.navy;

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { signIn, refreshProfile } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect') || '/';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { error } = await signIn(email, password);
      if (error) {
        setError('Fel e-postadress eller lösenord');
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
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="email" className="block text-sm font-semibold text-slate-700 mb-1.5">
          E-postadress
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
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
          autoComplete="current-password"
          required
          value={password}
          onChange={e => setPassword(e.target.value)}
          className="w-full px-4 py-3 text-base text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:border-transparent transition placeholder-slate-400"
          style={{ '--tw-ring-color': BRAND.blue } as React.CSSProperties}
          placeholder="••••••••"
        />
        {/* Under fältet, så att Tab går direkt från mejl till lösenord. */}
        <div className="mt-2 text-right">
          <Link
            href={`/auth/glomt-losenord${email ? `#email=${encodeURIComponent(email)}` : ''}`}
            className="text-sm font-semibold underline-offset-2 hover:underline"
            style={{ color: BRAND.blue }}
          >
            Glömt lösenordet?
          </Link>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full h-12 rounded-lg font-bold text-base text-white transition-opacity duration-200 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed mt-1"
        style={{ backgroundColor: NAV_BG }}
      >
        {loading ? 'Loggar in…' : 'Logga in'}
      </button>

      <p className="text-center text-sm text-slate-500">
        Inget konto?{' '}
        <Link href="/auth/signup" className="font-semibold underline-offset-2 hover:underline" style={{ color: BRAND.blue }}>
          Skapa konto
        </Link>
      </p>
    </form>
  );
}

/** Den som kommer från mejlet om frågorna ska se att den är på rätt väg. */
function Underrubrik() {
  return useSearchParams().get('redirect') === '/fragor' ? 'Sedan kommer du direkt till frågorna' : 'Välkommen tillbaka';
}

export default function AppLoginPage() {
  const mainSiteUrl = useMainSiteUrl();
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">

      {/* Brand bar */}
      <div className="px-5 py-4" style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-md mx-auto">
          <a href={mainSiteUrl} aria-label="Enkla Bokslut, till hemsidan" className="inline-block transition-opacity hover:opacity-80">
            <Wordmark className="text-[22px]" />
          </a>
        </div>
      </div>

      {/* Formulär */}
      <div className="flex-1 flex items-start sm:items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="text-center mb-6 sm:mb-8">
            <h1 className="text-[28px] sm:text-3xl font-extrabold tracking-tight mb-2" style={{ color: NAV_BG }}>Logga in</h1>
            <p className="text-slate-600 text-[15px]"><Suspense fallback="Välkommen tillbaka"><Underrubrik /></Suspense></p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8" style={{ boxShadow: `0 24px 64px ${NAV_BG}12` }}>
            <Suspense fallback={<div className="flex flex-col gap-4 animate-pulse"><div className="h-12 bg-slate-100 rounded-xl" /><div className="h-12 bg-slate-100 rounded-xl" /><div className="h-12 bg-slate-100 rounded-xl" /></div>}>
              <LoginForm />
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  );
}
