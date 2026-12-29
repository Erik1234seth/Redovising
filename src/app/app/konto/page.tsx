'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { createClient, jsonHeaders } from '@/lib/supabase';
import BytTillManad from '@/components/BytTillManad';
import { packages } from '@/data/packages';
import { TIDIGARE_PRIS } from '@/lib/tidigare-pris';
import { formateraPris, kundensPris } from '@/lib/kundpris';
import { baraArsbetalning } from '@/lib/arsbetalning';
import { arObetald } from '@/lib/obetald';
import { BRAND } from '@/components/Logo';

const NAV_BG = BRAND.navy;

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: CURRENT_YEAR - 1989 }, (_, i) => CURRENT_YEAR - i);

function getInitials(fullName: string | null | undefined, email: string) {
  if (fullName) {
    const parts = fullName.trim().split(' ');
    return parts.length >= 2
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : parts[0][0].toUpperCase();
  }
  return email[0].toUpperCase();
}

export default function KontoPage() {
  const { user, profile, loading, signOut, refreshProfile } = useAuth();
  const router = useRouter();

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [orgNr, setOrgNr] = useState('');
  const [phone, setPhone] = useState('');
  const [adress, setAdress] = useState('');
  const [postnummer, setPostnummer] = useState('');
  const [ort, setOrt] = useState('');
  const [momsnr, setMomsnr] = useState('');
  const [verksamhet, setVerksamhet] = useState('');
  const [momsPeriod, setMomsPeriod] = useState<'månadsvis' | 'kvartalsvis' | 'helår' | 'ingen-moms' | null>(null);
  const [startAr, setStartAr] = useState<number | null>(null);
  const [bokforingMetod, setBokforingMetod] = useState<'excel-kalkylark' | 'hemsidan' | 'maila-underlag' | null>(null);
  const [formInitialized, setFormInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subscription, setSubscription] = useState<{ status: string; billing_period: string; current_period_end: string | null; pris_kr: number | null } | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState<'monthly' | 'yearly' | null>(null);

  useEffect(() => {
    if (!loading && !user) router.push('/auth/login');
  }, [user, loading, router]);

  const hamtaAbonnemang = async () => {
    try {
      const res = await fetch('/api/stripe/subscription-status', { method: 'POST', headers: await jsonHeaders() });
      const { subscription: s } = await res.json();
      setSubscription(s ?? null);
      return s?.billing_period as string | undefined;
    } catch { return undefined; }
  };

  // Tillbaka från Stripe efter bytet till månad: beskedet dröjer några sekunder
  const [vantarPaByte, setVantarPaByte] = useState(false);
  useEffect(() => {
    if (!user?.email) return;
    let avbruten = false;
    (async () => {
      const byte = new URLSearchParams(window.location.search).get('byte') === 'klart';
      setVantarPaByte(byte);
      let period = await hamtaAbonnemang();
      for (let i = 0; byte && period !== 'monthly' && i < 8 && !avbruten; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        if (!avbruten) period = await hamtaAbonnemang();
      }
      if (byte && !avbruten) {
        await refreshProfile();
        setVantarPaByte(false);
        window.history.replaceState(null, '', window.location.pathname);
      }
    })();
    return () => { avbruten = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Den som har det tidigare årspriset har det tidigare priset per månad också
  const harTidigarePris = !!profile?.tidigare_pris
    || (subscription?.billing_period === 'yearly' && subscription.pris_kr === TIDIGARE_PRIS.yearlyPrice);
  const manadspris = harTidigarePris ? TIDIGARE_PRIS.price : packages[0].price;

  useEffect(() => {
    if (profile && !formInitialized) {
      setFullName(profile.full_name ?? '');
      setCompanyName(profile.company_name ?? '');
      setOrgNr(profile.org_nr ?? '');
      setPhone(profile.phone ?? '');
      setAdress(profile.adress ?? '');
      setPostnummer(profile.postnummer ?? '');
      setOrt(profile.ort ?? '');
      setMomsnr(profile.momsnr ?? '');
      setVerksamhet(profile.verksamhet ?? '');
      setMomsPeriod(profile.moms_period ?? null);
      setStartAr(profile.start_ar ?? null);
      setBokforingMetod(profile.bokforing_metod ?? null);
      setFormInitialized(true);
    }
  }, [profile, formInitialized]);

  useEffect(() => {
    if (!formInitialized) return;
    const digits = orgNr.replace(/\D/g, '');
    if (digits.length > 0) {
      const generated = `SE${digits}01`;
      setMomsnr(prev => {
        const prevDigits = (profile?.org_nr ?? '').replace(/\D/g, '');
        const prevGenerated = prevDigits ? `SE${prevDigits}01` : '';
        return prev === '' || prev === prevGenerated ? generated : prev;
      });
    }
  }, [orgNr]);

  if (loading || !user) {
    return (
      <div className="flex-1 flex items-center justify-center h-screen bg-slate-50">
        <div className="w-5 h-5 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  async function handleSave() {
    if (!user) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const supabase = createClient();
      const { error: dbError } = await supabase
        .from('profiles')
        .update({
          full_name: fullName || null,
          company_name: companyName || null,
          org_nr: orgNr || null,
          phone: phone || null,
          adress: adress || null,
          postnummer: postnummer || null,
          ort: ort || null,
          momsnr: momsnr || null,
          verksamhet: verksamhet || null,
          moms_period: momsPeriod,
          start_ar: startAr,
          bokforing_metod: bokforingMetod,
        })
        .eq('id', user.id);

      if (dbError) throw dbError;
      await refreshProfile();
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setError('Något gick fel. Försök igen.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStartCheckout(billingPeriod: 'monthly' | 'yearly') {
    if (!user?.email) return;
    setCheckoutLoading(billingPeriod);
    const res = await fetch('/api/stripe/checkout', {
      method: 'POST',
      headers: await jsonHeaders(),
      body: JSON.stringify({ billingPeriod }),
    });
    const { url } = await res.json();
    if (url) window.location.href = url;
    else setCheckoutLoading(null);
  }

  // Årsvis: ingen kortbetalning — ge åtkomst direkt, fakturera i efterhand.
  async function handleYearlySignup() {
    if (!user?.email) return;
    setCheckoutLoading('yearly');
    try {
      const res = await fetch('/api/yearly-signup', {
        method: 'POST',
        headers: await jsonHeaders(),
        body: JSON.stringify({ name: profile?.full_name || '' }),
      });
      const { ok } = await res.json();
      if (ok) {
        await refreshProfile();
        window.location.reload();
      } else {
        setCheckoutLoading(null);
      }
    } catch {
      setCheckoutLoading(null);
    }
  }

  async function handleManageSubscription() {
    if (!user?.email) return;
    setPortalLoading(true);
    const res = await fetch('/api/stripe/portal', { method: 'POST', headers: await jsonHeaders() });
    const { url } = await res.json();
    if (url) window.location.href = url;
    else setPortalLoading(false);
  }

  async function handleSignOut() {
    await signOut();
    router.push('/auth/login');
  }

  const initials = getInitials(profile?.full_name, user.email ?? '?');

  return (
    <div className="flex flex-col min-h-full bg-slate-50">

      {/* Header */}
      <div className="px-8 pt-12 pb-6">
        <h1 className="text-3xl font-extrabold text-slate-800 tracking-tight">Mitt konto</h1>
        <p className="text-slate-400 text-sm mt-2">Hantera din profil och inställningar</p>
      </div>

      <div className="px-8 pb-12 max-w-2xl flex flex-col gap-5">

        {/* Profilkort */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <div className="flex items-center gap-4 mb-6">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-white text-lg font-bold flex-shrink-0"
              style={{ backgroundColor: NAV_BG }}
            >
              {initials}
            </div>
            <div>
              <p className="font-bold text-slate-800 text-lg leading-tight">{profile?.full_name ?? user.email?.split('@')[0]}</p>
              <p className="text-slate-400 text-sm">{user.email}</p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Namn</label>
              <input
                type="text"
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                placeholder="Ditt namn"
                className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">E-post</label>
              <input
                type="email"
                value={user.email ?? ''}
                disabled
                className="w-full px-4 py-2.5 text-sm text-slate-400 bg-slate-100 border border-slate-200 rounded-xl cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Telefon</label>
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="070-000 00 00"
                className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Företagsnamn</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={e => setCompanyName(e.target.value)}
                  placeholder="Din enskilda firma"
                  className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                  style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Organisationsnummer</label>
                <input
                  type="text"
                  value={orgNr}
                  onChange={e => setOrgNr(e.target.value)}
                  placeholder="XXXXXXXX-XXXX"
                  className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                  style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Adress</label>
              <input
                type="text"
                value={adress}
                onChange={e => setAdress(e.target.value)}
                placeholder="Gatuadress"
                className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Postnummer</label>
                <input
                  type="text"
                  value={postnummer}
                  onChange={e => setPostnummer(e.target.value)}
                  placeholder="123 45"
                  className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                  style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Ort</label>
                <input
                  type="text"
                  value={ort}
                  onChange={e => setOrt(e.target.value)}
                  placeholder="Stockholm"
                  className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                  style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Momsregistreringsnummer (VAT)</label>
              <input
                type="text"
                value={momsnr}
                onChange={e => setMomsnr(e.target.value)}
                placeholder="SE556000000001"
                className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white transition"
                style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
              />
              <p className="text-xs text-slate-400 mt-1">Visas på fakturor. För enskild firma: SE + personnummer + 01</p>
            </div>
          </div>
        </div>

        {/* Verksamhetskort */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h2 className="font-bold text-slate-800 mb-1">Din verksamhet</h2>
          <p className="text-xs text-slate-400 mb-4">Används för att bokföra rätt och ge bättre förslag</p>

          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Beskrivning</label>
              <textarea
                rows={3}
                value={verksamhet}
                onChange={e => setVerksamhet(e.target.value)}
                placeholder="Beskriv kort vad du säljer eller utför..."
                className="w-full px-4 py-2.5 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:bg-white resize-none transition"
                style={{ '--tw-ring-color': NAV_BG } as React.CSSProperties}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Momsredovisning</label>
              <div className="flex flex-col gap-2">
                {(['månadsvis', 'kvartalsvis', 'helår'] as const).map(val => {
                  const labels: Record<string, string> = { månadsvis: 'Månadsvis', kvartalsvis: 'Kvartalsvis', helår: 'En gång per år' };
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMomsPeriod(val)}
                      className="flex items-center justify-between px-4 py-2.5 rounded-xl border-2 text-left transition-all duration-100"
                      style={{
                        borderColor: momsPeriod === val ? NAV_BG : '#e2e8f0',
                        backgroundColor: momsPeriod === val ? NAV_BG : 'transparent',
                      }}
                    >
                      <span className="text-sm font-semibold" style={{ color: momsPeriod === val ? 'white' : '#475569' }}>
                        {labels[val]}
                      </span>
                      {momsPeriod === val && (
                        <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Startår för enskilda firman</label>
              <div className="grid grid-cols-5 gap-1.5 max-h-44 overflow-y-auto pr-1">
                {YEARS.map(year => (
                  <button
                    key={year}
                    type="button"
                    onClick={() => setStartAr(year)}
                    className="py-2 rounded-lg text-xs font-semibold border-2 transition-all duration-100"
                    style={{
                      borderColor: startAr === year ? NAV_BG : '#e2e8f0',
                      backgroundColor: startAr === year ? NAV_BG : 'transparent',
                      color: startAr === year ? 'white' : '#475569',
                    }}
                  >
                    {year}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Bokföringsmetod */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h2 className="font-bold text-slate-800 mb-1">Hur vill du bokföra?</h2>
          <p className="text-xs text-slate-400 mb-4">Styr vilken genväg som visas på startsidan</p>
          <div className="flex flex-col gap-2">
            {([
              { val: 'excel-kalkylark', label: 'Excel / Kalkylark', desc: 'Jag skickar in en fil' },
              { val: 'hemsidan', label: 'Via hemsidan', desc: 'Jag bokför själv' },
              { val: 'maila-underlag', label: 'Maila underlag', desc: 'Jag mailar in mitt underlag' },
            ] as const).map(({ val, label, desc }) => (
              <button
                key={val}
                type="button"
                onClick={() => setBokforingMetod(val)}
                className="flex items-center justify-between px-4 py-3 rounded-xl border-2 text-left transition-all duration-100"
                style={{
                  borderColor: bokforingMetod === val ? NAV_BG : '#e2e8f0',
                  backgroundColor: bokforingMetod === val ? NAV_BG : 'transparent',
                }}
              >
                <div>
                  <p className="text-sm font-semibold" style={{ color: bokforingMetod === val ? 'white' : '#334155' }}>{label}</p>
                  <p className="text-xs mt-0.5" style={{ color: bokforingMetod === val ? 'rgba(255,255,255,0.7)' : '#94a3b8' }}>{desc}</p>
                </div>
                {bokforingMetod === val && (
                  <svg className="w-4 h-4 text-white flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Spara + fel */}
        {error && (
          <p className="text-xs text-red-500 text-center">{error}</p>
        )}

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="w-full py-3 text-sm font-bold text-white rounded-xl transition-opacity disabled:opacity-60"
          style={{ backgroundColor: NAV_BG }}
        >
          {saving ? 'Sparar...' : saved ? 'Sparat!' : 'Spara ändringar'}
        </button>

        {/* Integrationer */}
        <Link
          href="/integrationer"
          className="group flex items-center justify-between bg-white rounded-2xl border border-slate-200 p-6 hover:border-slate-300 hover:shadow-md transition-all duration-150"
        >
          <div>
            <h2 className="font-bold text-slate-800 mb-1">Integrationer</h2>
            <p className="text-xs text-slate-400">Koppla bank, kassa eller webbutik så hämtas allt automatiskt</p>
          </div>
          <svg className="w-4 h-4 text-slate-300 group-hover:text-slate-400 group-hover:translate-x-0.5 transition-all duration-150" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </Link>

        {/* Prenumeration */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h2 className="font-bold text-slate-800 mb-1">Prenumeration</h2>
          <p className="text-xs text-slate-400 mb-4">Hantera din betalning och ditt abonnemang</p>

          {subscription ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-sm text-slate-500">Status</span>
                <span
                  className="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: subscription.status === 'active' || subscription.status === 'invoice' ? '#dcfce7' : '#fee2e2',
                    color: subscription.status === 'active' || subscription.status === 'invoice' ? '#166534' : '#991b1b',
                  }}
                >
                  {subscription.status === 'active' || subscription.status === 'invoice' ? 'Aktiv' : subscription.status === 'canceled' ? 'Avslutad' : arObetald(subscription.status) ? 'Obetald' : subscription.status}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-sm text-slate-500">Plan</span>
                <span className="text-sm font-semibold text-slate-700">
                  {formateraPris(kundensPris(subscription), subscription.billing_period)}
                </span>
              </div>
              {subscription.current_period_end && (
                <div className="flex items-center justify-between py-2">
                  <span className="text-sm text-slate-500">
                    {subscription.status === 'canceled' ? 'Aktiv till' : 'Förnyas'}
                  </span>
                  <span className="text-sm text-slate-700">
                    {new Date(subscription.current_period_end).toLocaleDateString('sv-SE', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </span>
                </div>
              )}
              {vantarPaByte ? (
                <p role="status" className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Tack! Vi registrerar din betalning. Det tar några sekunder.
                </p>
              ) : subscription.billing_period === 'yearly' ? (
                <>
                  <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                    Du betalar inget löpande. Vi skickar en faktura på {kundensPris(subscription).toLocaleString('sv-SE')} kr (exkl. moms) efter att bokslut och firmans deklaration är inlämnade.
                  </p>
                  {subscription.status === 'invoice' && !baraArsbetalning() && (
                    <BytTillManad pris={manadspris} onKlart={async () => { await hamtaAbonnemang(); await refreshProfile(); }} />
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleManageSubscription}
                  disabled={portalLoading}
                  className="w-full mt-2 py-2.5 text-sm font-bold text-white rounded-xl transition-opacity disabled:opacity-60"
                  style={{ backgroundColor: NAV_BG }}
                >
                  {portalLoading ? 'Öppnar portalen...' : 'Hantera prenumeration →'}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-slate-400 mb-1">
                {baraArsbetalning() ? 'Starta ditt abonnemang för att komma igång.' : 'Välj ett abonnemang för att komma igång.'}
              </p>
              {!baraArsbetalning() && (
              <button
                type="button"
                onClick={() => handleStartCheckout('monthly')}
                disabled={checkoutLoading !== null}
                className="flex items-center justify-between w-full px-4 py-3 rounded-xl border-2 border-slate-200 hover:border-slate-300 transition-all disabled:opacity-60"
              >
                <div className="text-left">
                  <p className="text-sm font-bold text-slate-700">Månadsvis</p>
                  <p className="text-xs text-slate-400">Ingen bindningstid</p>
                </div>
                <span className="text-sm font-extrabold" style={{ color: NAV_BG }}>
                  {checkoutLoading === 'monthly' ? '...' : formateraPris(manadspris, 'monthly')}
                </span>
              </button>
              )}
              <button
                type="button"
                onClick={handleYearlySignup}
                disabled={checkoutLoading !== null}
                className="flex items-center justify-between w-full px-4 py-3 rounded-xl border-2 transition-all disabled:opacity-60"
                style={{ borderColor: NAV_BG, backgroundColor: `${NAV_BG}08` }}
              >
                <div className="text-left">
                  <p className="text-sm font-bold text-slate-700">Årsvis <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded" style={{ backgroundColor: BRAND.blue, color: 'white' }}>BETALA EFTER BOKSLUT</span></p>
                  <p className="text-xs text-slate-400">
                    {baraArsbetalning()
                      ? 'För 2026 finns bara årsbetalning: 4 788 kr för hela året, faktureras efter att bokslut och firmans deklaration är inlämnade'
                      : 'Betala inget nu — faktureras efter att bokslut och firmans deklaration är inlämnade'}
                  </p>
                </div>
                <span className="text-sm font-extrabold" style={{ color: NAV_BG }}>
                  {checkoutLoading === 'yearly' ? '...' : baraArsbetalning() ? '399 kr/mån' : formateraPris(harTidigarePris ? TIDIGARE_PRIS.yearlyPrice : packages[0].yearlyPrice, 'yearly')}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Logga ut */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center justify-between">
          <div>
            <p className="font-semibold text-slate-700 text-sm">Logga ut</p>
            <p className="text-xs text-slate-400 mt-0.5">Du loggas ut från alla enheter</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
          >
            Logga ut
          </button>
        </div>

      </div>
    </div>
  );
}
