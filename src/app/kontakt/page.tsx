'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BRAND } from '@/components/Logo';
import { trackConversion } from '@/lib/google-ads';

// Samma färger som startsidan (BRAND, ombrandningen 2026-12-05). Korallen är borta.
const NAV_BG = BRAND.navy;
const ACCENT = BRAND.accent;
const BLUE = BRAND.blue;

/**
 * Kontaktsidan. Sedan 2026-12-19 går formuläret samma väg som startsidans
 * (/api/valkommen-lead): den som inte är kund får ett mejl direkt från Eriks
 * Gmail med svar på frågan, hur allt fungerar och en länk för att skapa konto.
 * Förut gick det bara en notis till oss och besökaren fick vänta på ett svar
 * som ingen skickade automatiskt. Sidan lovar därför ingen svarstid.
 */
export default function KontaktPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    try {
      const res = await fetch('/api/valkommen-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, notes: message, contactMethod: 'email', ref: 'kontaktsida' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Kunde inte skicka meddelandet');
      trackConversion('kontaktformular');
      setSentTo(email);
      setName('');
      setEmail('');
      setPhone('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Kunde inte skicka meddelandet. Försök igen.');
    } finally {
      setIsLoading(false);
    }
  };

  const falt =
    'w-full px-4 py-3 bg-white border border-slate-300 rounded-lg text-base text-slate-800 outline-none focus:ring-2 focus:border-transparent placeholder-slate-400 transition';
  const ring = { '--tw-ring-color': BLUE } as React.CSSProperties;

  return (
    <div className="bg-white min-h-screen">

      {/* ── Sidhuvud, samma formspråk som /priser ── */}
      <section style={{ backgroundColor: NAV_BG }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-11 pb-12 sm:pt-14 sm:pb-16">
          <div className="w-14 h-[5px] rounded-full mb-6" style={{ backgroundColor: ACCENT }} />
          <h1 className="text-[32px] sm:text-[44px] font-bold leading-[1.1] tracking-[-0.02em] text-white">
            Hur kan vi hjälpa dig?
          </h1>
          <p className="mt-4 text-[17px] leading-relaxed text-white/85 max-w-[34rem]">
            Skriv din fråga i formuläret, så får du ett mejl direkt med svaret och med hur allt fungerar.
          </p>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
        <div className="grid md:grid-cols-2 gap-10 lg:gap-14">

          {/* Formuläret först: på mobil är det det besökaren kom hit för. */}
          <div className="md:order-2 bg-white border border-slate-200 rounded-2xl shadow-[0_8px_30px_rgba(10,35,61,0.08)] p-5 sm:p-8">
            {sentTo ? (
              <div className="text-center py-8">
                <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: BRAND.mintSurface }}>
                  <svg className="w-7 h-7" fill="none" stroke={BRAND.green} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h2 className="text-xl font-extrabold mb-2" style={{ color: NAV_BG }}>Mejlet är på väg</h2>
                <p className="text-slate-600 text-[15px] leading-relaxed mb-6">
                  Vi har skickat ett mejl till <span className="font-semibold break-all">{sentTo}</span>.
                  Ser du det inte inom några minuter, kolla skräpposten.
                </p>
                <button
                  onClick={() => setSentTo('')}
                  className="text-sm font-semibold underline underline-offset-4"
                  style={{ color: BLUE }}
                >
                  Skicka en fråga till
                </button>
              </div>
            ) : (
              <>
                <h2 className="text-xl font-extrabold mb-5" style={{ color: NAV_BG }}>Ställ en fråga</h2>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="namn" className="block text-sm font-semibold text-slate-700 mb-1.5">Namn</label>
                    <input id="namn" type="text" required value={name} onChange={(e) => setName(e.target.value)}
                      placeholder="Ditt namn" className={falt} style={ring} />
                  </div>
                  <div>
                    <label htmlFor="epost" className="block text-sm font-semibold text-slate-700 mb-1.5">E-post</label>
                    <input id="epost" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                      placeholder="din@epost.se" className={falt} style={ring} />
                  </div>
                  <div>
                    <label htmlFor="telefon" className="block text-sm font-semibold text-slate-700 mb-1.5">
                      Telefon <span className="font-normal text-slate-500">· Frivilligt</span>
                    </label>
                    <input id="telefon" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
                      placeholder="070-123 45 67" className={falt} style={ring} />
                  </div>
                  <div>
                    <label htmlFor="meddelande" className="block text-sm font-semibold text-slate-700 mb-1.5">Din fråga</label>
                    <textarea id="meddelande" required rows={5} value={message} onChange={(e) => setMessage(e.target.value)}
                      placeholder="T.ex. Jag har en webbshop, funkar det?" className={`${falt} resize-none`} style={ring} />
                  </div>

                  {error && (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-12 font-bold rounded-lg text-white text-base transition-opacity duration-200 hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
                    style={{ backgroundColor: NAV_BG }}
                  >
                    {isLoading ? 'Skickar…' : 'Skicka frågan'}
                  </button>
                </form>
              </>
            )}
          </div>

          {/* Kontaktuppgifterna */}
          <div className="md:order-1">
            <h2 className="text-xl font-extrabold mb-6" style={{ color: NAV_BG }}>Kontaktuppgifter</h2>
            <div className="space-y-6 mb-8">
              {[
                {
                  icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />,
                  label: 'E-post',
                  content: <a href="mailto:erik@enklabokslut.se" className="font-semibold underline underline-offset-4 text-[15px]" style={{ color: BLUE }}>erik@enklabokslut.se</a>,
                },
                {
                  icon: <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />,
                  label: 'Telefon',
                  content: (
                    <>
                      <a href="tel:+46725191616" className="font-semibold underline underline-offset-4 text-[15px]" style={{ color: BLUE }}>072-519 16 16</a>
                      <p className="text-sm text-slate-500 mt-0.5">Vardagar 9:00–17:00</p>
                    </>
                  ),
                },
              ].map(({ icon, label, content }) => (
                <div key={label} className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: BRAND.skySurface }}>
                    <svg className="w-5 h-5" fill="none" stroke={BLUE} viewBox="0 0 24 24" aria-hidden="true">{icon}</svg>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-700 mb-0.5">{label}</p>
                    {content}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl p-6" style={{ backgroundColor: NAV_BG }}>
              <h3 className="font-bold text-white text-lg mb-1">Vill du komma igång direkt?</h3>
              <p className="text-white/75 text-[15px] mb-5 leading-relaxed">
                Svara på tre korta frågor så ser du om Enkla Bokslut passar din firma. Det tar under en minut.
              </p>
              <Link
                href="/?start=bli-kund&k=kontakt"
                className="inline-flex items-center justify-center h-12 px-7 rounded-lg text-base font-bold transition-colors duration-200 hover:bg-[#8db6f5]"
                style={{ backgroundColor: ACCENT, color: NAV_BG }}
              >
                Kom igång
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-10 rounded-xl p-5" style={{ backgroundColor: BRAND.skySurface }}>
          <h3 className="font-semibold text-sm mb-1.5" style={{ color: NAV_BG }}>Personuppgifter och GDPR</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Vi värnar om din integritet. De uppgifter du delar med oss hanteras enligt GDPR och används
            för att svara på din fråga. Vi delar aldrig dina uppgifter med tredje part. Läs mer i vår{' '}
            <Link href="/integritetspolicy" className="underline underline-offset-4" style={{ color: BLUE }}>integritetspolicy</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
